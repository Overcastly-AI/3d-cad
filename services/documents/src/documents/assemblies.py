"""``/api/v1/assemblies`` — assembly CRUD (graph of instances + mates).

Implements the write rules of docs/design/assemblies.md §1: a NEW document type
(§1.1) with owner-scoped auth + uniform-404 visibility (mirroring
:mod:`documents.parts`), optimistic concurrency via ``doc_version`` (stale write
→ **422**, keeping 409 unambiguous for the dependents conflict — the
feature-tree.md §1.2 pattern), cross-document integrity enforced at write time
(existence + acyclicity + 409-with-dependents — §1.2, NOT a DB FK), and
dense-integer renumbering of the stable instance/mate order.

This service never imports kernel code (CLAUDE.md service boundaries): a mate
names part geometry with pure-pydantic signatures (:mod:`loft_wire.
assemblies`), never a kernel type. Acyclicity is a bounded documents-side walk
over the sub-assembly instance edges (§1.2) — the cross-document analogue of the
part tree's strict-backward acyclicity — rejected cleanly at write time, never a
stack overflow at eval.
"""

import uuid
from collections.abc import Mapping, Sequence
from typing import Annotated, Any

from fastapi import APIRouter, Query, status
from loft_wire.assemblies import (
    MAX_ASSEMBLY_INSTANCES,
    MAX_ASSEMBLY_MATES,
    AssemblyBomResponse,
    AssemblyCreate,
    AssemblyGraphResponse,
    AssemblyListItem,
    AssemblyListResponse,
    AssemblyResponse,
    AssemblyUndoRedoRequest,
    AssemblyUpdate,
    EvaluateAssemblyRequest,
    EvaluatedInstance,
    EvaluatedMate,
    InstanceCreate,
    InstanceMutationResponse,
    InstanceResponse,
    InstanceUpdate,
    LockMate,
    Mate,
    MateCreate,
    MateMutationResponse,
    MateParams,
    MateResponse,
    Placement,
    mate_instance_ids,
)
from loft_wire.component_mirrors import ComponentMirror, EvaluatedMirror
from loft_wire.component_patterns import EvaluatedPattern
from loft_wire.design_parts import OwnPart
from loft_wire.fasteners import FastenerInfo
from loft_wire.features import EvaluatedFeatureInput
from loft_wire.materials import MaterialAssignment
from py_kit import ConflictError, NotFoundError, ValidationApiError, get_logger
from py_kit.db import SessionDep
from pydantic import TypeAdapter
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from documents import db
from documents.assembly_history import (
    ASSEMBLY_HISTORY,
    ordered_instances,
    ordered_mates,
    ordered_mirrors,
    ordered_patterns,
)
from documents.bom import assembly_bom, parse_pattern_counts
from documents.component_names import parts_follow
from documents.custom_features import SentMembers
from documents.db_document_settings import (
    SIZE_DISPLAY,
    size_display_changes,
    size_display_of,
    stored_places,
)
from documents.fastener_rows import fasteners_of
from documents.features import evaluation_materials, evaluation_prefix
from documents.filing import resolve_destination
from documents.history_core import Direction
from documents.holds import hold_of, refuse_held
from documents.instance_removal import remove_instances
from documents.joint_rules import reject_out_of_limits
from documents.mirror_rows import (
    mirror_response,
)
from documents.occurrences import (
    OccurrenceWalk,
    mate_members,
    reject_oversize,
)
from documents.own_parts import component_counts, own_parts, placed_own_parts
from documents.part_copies import copies_shown
from documents.part_ownership import cross_back, hold_parts
from documents.parts import (
    Principal,
    get_owned_assembly,
    referenced_document_exists,
    reject_if_instanced,
)
from documents.pattern_rows import (
    PATTERN_ADAPTER,
    pattern_response,
)

_logger = get_logger("documents.assemblies")

router = APIRouter(prefix="/api/v1/assemblies", tags=["assemblies"])

#: Reconstruct a stored mate row's params into the discriminated union.
MATE_ADAPTER: TypeAdapter[Mate] = TypeAdapter(Mate)


# --- shared plumbing --------------------------------------------------------------


def ensure_fresh(assembly: db.Assembly, expected_version: int) -> None:
    """Optimistic-concurrency gate: stale writes are 422 (design §1.2).

    422 — NOT 409 — so the two write-failure modes are distinguishable by
    status alone (409 stays reserved for the delete-with-dependents conflict).
    """
    if assembly.doc_version != expected_version:
        raise ValidationApiError(
            "Stale assembly version: the assembly changed since it was last read.",
            code="stale_assembly_version",
            details={
                "provided": expected_version,
                "current": assembly.doc_version,
            },
        )


async def get_instance(
    session: AsyncSession, assembly: db.Assembly, instance_id: uuid.UUID
) -> db.Instance:
    """An instance of *assembly*, or 404 (unknown id == another assembly's id)."""
    instance = await session.get(db.Instance, instance_id)
    if instance is None or instance.assembly_id != assembly.id:
        raise NotFoundError("Instance not found.", code="instance_not_found")
    return instance


async def get_mate(
    session: AsyncSession, assembly: db.Assembly, mate_id: uuid.UUID
) -> db.Mate:
    """A mate of *assembly*, or 404 (unknown id == another assembly's id)."""
    mate = await session.get(db.Mate, mate_id)
    if mate is None or mate.assembly_id != assembly.id:
        raise NotFoundError("Mate not found.", code="mate_not_found")
    return mate


async def ensure_mate_members(
    session: AsyncSession,
    owner_id: uuid.UUID,
    assembly_id: uuid.UUID,
    mate: MateParams,
) -> None:
    """Every instance *mate* names is a distinct member of this assembly.

    A mate is a constraint EDGE between two DISTINCT instances; naming one
    instance on both sides is degenerate (``mate_self_reference`` 422), and an
    instance of another assembly is refused (``mate_instance_unknown`` 422).

    A member is a direct instance or a PART inside a sub-assembly instance,
    named by its occurrence id (:mod:`documents.occurrences`) — a joint to the
    wheel's rim. Two parts of the same rigid sub-assembly cannot move relative
    to each other (``mate_within_sub_assembly`` 422), and a face, edge or origin
    must belong to a part, never to a sub-assembly as a whole
    (``mate_needs_part`` 422; a ``lock`` names instances, so it may).
    """
    named_ids = mate_instance_ids(mate)
    if named_ids[0] == named_ids[1]:
        raise ValidationApiError(
            "A mate cannot constrain an instance to itself.",
            code="mate_self_reference",
            details={"instance_id": str(named_ids[0])},
        )
    members = await mate_members(session, owner_id, assembly_id, set(named_ids))
    for named_id in named_ids:
        member = members.get(named_id)
        if member is None:
            raise ValidationApiError(
                f"Mate references instance {named_id}, which is not part of this "
                "assembly.",
                code="mate_instance_unknown",
                details={"instance_id": str(named_id)},
            )
        if member.is_sub_assembly and not isinstance(mate, LockMate):
            raise ValidationApiError(
                "A joint or mate attaches to a part: pick a face, edge or point of "
                "a part inside the sub-assembly.",
                code="mate_needs_part",
                details={"instance_id": str(named_id)},
            )
    if members[named_ids[0]].group_id == members[named_ids[1]].group_id:
        raise ValidationApiError(
            "Both parts are inside the same rigid sub-assembly, so they cannot move "
            "relative to each other. Join them in the sub-assembly itself.",
            code="mate_within_sub_assembly",
            details={"instance_id": str(members[named_ids[0]].group_id)},
        )


async def _count(
    session: AsyncSession,
    model: type[db.Instance] | type[db.Mate],
    assembly_id: uuid.UUID,
) -> int:
    """How many instances/mates the assembly already has (append position)."""
    result = await session.execute(
        select(func.count()).select_from(model).where(model.assembly_id == assembly_id)
    )
    return int(result.scalar_one())


async def _shift_down(
    session: AsyncSession,
    model: type[db.Instance] | type[db.Mate],
    assembly_id: uuid.UUID,
    from_index: int,
) -> None:
    """Close the gap left by a delete: shift every row at/after *from_index* by
    -1, ascending so the shuffle is legal even under IMMEDIATE unique checking."""
    result = await session.execute(
        select(model.id, model.order_index)
        .where(model.assembly_id == assembly_id, model.order_index >= from_index)
        .order_by(model.order_index)
    )
    for row_id, order_index in result.all():
        await session.execute(
            update(model).where(model.id == row_id).values(order_index=order_index - 1)
        )


# --- cross-document integrity (§1.2) ----------------------------------------------


async def _sub_assembly_children(
    session: AsyncSession, assembly_id: uuid.UUID
) -> list[uuid.UUID]:
    """The assembly ids this assembly instances as SUB-ASSEMBLIES (graph edges)."""
    result = await session.execute(
        select(db.Instance.ref_document_id).where(
            db.Instance.assembly_id == assembly_id,
            db.Instance.ref_document_kind == "assembly",
        )
    )
    return list(result.scalars())


async def serialize_owner_writes(session: AsyncSession, owner_id: uuid.UUID) -> None:
    """Serialize cycle-sensitive writes PER OWNER before the acyclicity walk.

    The :func:`_reaches` guard is read-then-write: it walks sub-assembly edges
    with plain unlocked SELECTs, then the caller commits a new edge. Row-locking
    only the mutated assembly (``get_owned_assembly(for_update=True)``) does NOT
    close the window: under READ COMMITTED two concurrent SAME-OWNER reciprocal
    adds — "B into A" (row-locks A) and "A into B" (row-locks B) — each run the
    walk without seeing the other's uncommitted edge, both pass, both commit →
    a persisted cycle A→B→A, defeating the write-time acyclicity invariant the
    whole Assemblies pillar relies on (eval assuming an acyclic graph).

    A transaction-scoped Postgres advisory lock keyed on the owner makes at
    most one cycle-creating write per owner run its check+write at a time (a
    SINGLE lock per owner → deadlock-free, auto-released at commit/rollback);
    the loser then walks the winner's now-committed edge and is cleanly
    rejected ``assembly_cycle``. Acquired AFTER the disjoint per-row FOR UPDATE
    locks, but since all cycle writers contend on the one owner lock at most one
    is ever in the critical section — no lock-order cycle, so no deadlock.

    SQLite (the unit-test dialect) already globally serializes writes (one
    writer), so the TOCTOU cannot occur there and ``pg_advisory_xact_lock`` does
    not exist — skip the lock on any non-Postgres dialect (the same
    dialect-aware posture as :func:`get_owned_assembly`'s ``for_update``).

    A fastener insert (:mod:`documents.fasteners`) takes the same lock before
    it looks for the library part it may have to make.
    """
    if session.get_bind().dialect.name != "postgresql":
        return
    await session.execute(
        select(func.pg_advisory_xact_lock(func.hashtext(str(owner_id))))
    )


async def _reaches(session: AsyncSession, start: uuid.UUID, target: uuid.UUID) -> bool:
    """Is *target* reachable from *start* over sub-assembly edges (inclusive)?

    A bounded, deterministic documents-side DFS (§1.2, no kernel). Adding an
    instance that makes assembly A reference sub-assembly X creates the edge
    A→X; that closes a cycle iff X can already reach A (``_reaches(X, A)``) —
    which subsumes the direct self-reference X == A. ``seen`` bounds the walk
    even on a (pre-existing) malformed graph, so it can never loop forever.
    """
    seen: set[uuid.UUID] = set()
    stack: list[uuid.UUID] = [start]
    while stack:
        node = stack.pop()
        if node == target:
            return True
        if node in seen:
            continue
        seen.add(node)
        stack.extend(await _sub_assembly_children(session, node))
    return False


async def _reject_cycle_or_overflow(
    session: AsyncSession,
    owner_id: uuid.UUID,
    assembly: db.Assembly,
    child_id: uuid.UUID,
) -> None:
    """Refuse inserting assembly *child_id* into *assembly* when it would make
    the assembly contain itself."""
    if await _reaches(session, child_id, assembly.id):
        child = await session.get(db.Assembly, child_id)
        child_name = child.name if child is not None else str(child_id)
        message = (
            "An assembly cannot be inserted into itself."
            if child_id == assembly.id
            else f"{child_name} already contains {assembly.name}, so inserting it "
            "here would make the assembly contain itself."
        )
        raise ValidationApiError(
            message,
            code="assembly_cycle",
            details={"ref_document_id": str(child_id)},
        )


# --- serialization ----------------------------------------------------------------


def _instance_response(instance: db.Instance) -> InstanceResponse:
    """Row → DTO (``from_attributes``): the Placement JSONB and the
    ``ref_document_kind`` string are validated into their models by pydantic."""
    return InstanceResponse.model_validate(instance)


def mate_response(mate: db.Mate) -> MateResponse:
    """Row → DTO: the params JSONB reassembled into the discriminated union."""
    return MateResponse(
        id=mate.id,
        assembly_id=mate.assembly_id,
        order_index=mate.order_index,
        mate=MATE_ADAPTER.validate_python(mate.params),
    )


def _parts_shown(instances: Sequence[db.Instance]) -> set[uuid.UUID]:
    return {row.ref_document_id for row in instances if row.ref_document_kind == "part"}


async def graph_response(
    session: AsyncSession, assembly: db.Assembly
) -> AssemblyGraphResponse:
    instances = await ordered_instances(session, assembly.id)
    mates = await ordered_mates(session, assembly.id)
    patterns = await ordered_patterns(session, assembly.id)
    mirrors = await ordered_mirrors(session, assembly.id)
    can_undo, can_redo = await ASSEMBLY_HISTORY.availability(session, assembly)
    return AssemblyGraphResponse(
        assembly=AssemblyResponse.model_validate(assembly),
        doc_version=assembly.doc_version,
        instances=[_instance_response(row) for row in instances],
        mates=[mate_response(row) for row in mates],
        patterns=[pattern_response(row) for row in patterns],
        mirrors=[mirror_response(row) for row in mirrors],
        own_parts=[
            OwnPart.model_validate(row)
            for row in await placed_own_parts(session, assembly.id)
        ],
        part_copies=await copies_shown(session, assembly, _parts_shown(instances)),
        can_undo=can_undo,
        can_redo=can_redo,
    )


# --- evaluation-request (documents → geometry INTENT, design §4/§7) ---------------


def _instance_part_key(instance: db.Instance) -> str:
    """The dedup key ``f"{ref_document_id}@{version-or-tip}"`` (design §4).

    Instances sharing it evaluate once and share one content-addressed mesh — the
    SAME key the web's ``buildEvaluateAssemblyRequest`` derives
    (``apps/web/src/assembly/evaluateRequest.ts``), so a server- and client-built
    request address identically. v1 tracks tip (``ref_pinned_version`` NULL) → ``tip``.
    """
    version = (
        "tip"
        if instance.ref_pinned_version is None
        else str(instance.ref_pinned_version)
    )
    return f"{instance.ref_document_id}@{version}"


async def _instance_part_inputs(
    session: AsyncSession, owner_id: uuid.UUID, instance: db.Instance
) -> tuple[list[EvaluatedFeatureInput], MaterialAssignment | None]:
    """The instanced part's evaluation-ready feature prefix AND its materials.

    Both come from the SAME part row read (one query, not two) and both are what
    the part's own evaluation-request carries, so an instance evaluates to the
    identical body and the identical mass as opening that part does
    (docs/design/materials.md §3). An empty prefix pairs with ``None`` materials:
    a part that contributes no body contributes no mass either.

    A PART instance resolves to its referenced part's rollback-applied, upcast prefix
    (:func:`documents.features.evaluation_prefix`, reused VERBATIM — one rollback/upcast
    implementation, DRY). A referenced part DELETED while still instanced yields an
    EMPTY prefix (never a 500), which geometry reports as a typed per-instance
    ``no_body`` (the §4 degrade-don't-fail posture).

    Owner-scoping is defense-in-depth (references are same-owner enforced at write).
    """
    part = await session.get(db.Part, instance.ref_document_id)
    if part is None or part.owner_id != owner_id:
        return [], None  # deleted / foreign referenced part → typed no_body
    sent: SentMembers = {}
    features = await evaluation_prefix(session, part, members_out=sent)
    return features, evaluation_materials(part, sent)


async def _fasteners(
    session: AsyncSession, instances: Sequence[db.Instance]
) -> dict[uuid.UUID, FastenerInfo]:
    """The library fasteners among the instanced parts, by part id: the same
    reading the part's own tree response carries, so the web's request agrees."""
    part_ids = {i.ref_document_id for i in instances if i.ref_document_kind == "part"}
    return await fasteners_of(session, part_ids)


async def build_evaluate_assembly_request(
    session: AsyncSession,
    assembly: db.Assembly,
    *,
    _built: dict[uuid.UUID, EvaluateAssemblyRequest] | None = None,
) -> EvaluateAssemblyRequest:
    """Resolve an assembly's graph → the ``EvaluateAssemblyRequest`` geometry solves.

    The documents-side twin of the web's ``buildEvaluateAssemblyRequest`` (design §4):
    each instance becomes an :class:`EvaluatedInstance` (dedup key + part feature prefix
    + authored seed pose + grounded flag), each mate an :class:`EvaluatedMate`. Reuses
    the SAME assembly-graph read the assembly endpoints use (:func:`ordered_instances` /
    :func:`ordered_mates`) and the SAME part-prefix resolution the part
    evaluation-request uses — documents sends INTENT, never a kernel body (CLAUDE.md
    boundaries).

    A SUB-ASSEMBLY instance carries its assembly's own request, built the same way
    (once per assembly, however often it is instanced), as ``sub_assembly``;
    geometry solves it as a rigid body. A sub-assembly deleted while still
    instanced degrades to an empty part (typed ``no_body``). Too many placed parts
    or too deep a nest is a typed 422 (``assembly_too_large`` /
    ``assembly_too_deep``), never a 500 building the request.
    """
    if _built is None:
        # Bounded before anything is built: a tree past the bounds is refused
        # here, never materialised (it can predate the write-time checks).
        await OccurrenceWalk(session, assembly.owner_id).require_within_bounds(
            assembly.id
        )
    built = {} if _built is None else _built
    instances = await ordered_instances(session, assembly.id)
    mates = await ordered_mates(session, assembly.id)
    fasteners = await _fasteners(session, instances)
    evaluated: list[EvaluatedInstance] = []
    for instance in instances:
        sub_assembly: EvaluateAssemblyRequest | None = None
        features: list[EvaluatedFeatureInput] = []
        materials: MaterialAssignment | None = None
        if instance.ref_document_kind == "assembly":
            child = await session.get(db.Assembly, instance.ref_document_id)
            if child is not None and child.owner_id == assembly.owner_id:
                sub_assembly = built.get(child.id)
                if sub_assembly is None:
                    sub_assembly = await build_evaluate_assembly_request(
                        session, child, _built=built
                    )
                    built[child.id] = sub_assembly
        else:
            features, materials = await _instance_part_inputs(
                session, assembly.owner_id, instance
            )
        evaluated.append(
            EvaluatedInstance(
                instance_id=instance.id,
                part_key=_instance_part_key(instance),
                name=instance.name,
                features=features,
                # The instanced part's OWN materials (materials.md §3) — the
                # assembly has no material of its own; its mass is the sum of
                # what its parts are made of, and is unknown while any part has
                # no material.
                materials=materials,
                placement=Placement.model_validate(instance.placement),
                grounded=instance.grounded,
                sub_assembly=sub_assembly,
                hold=hold_of(instance),
                fastener=fasteners.get(instance.ref_document_id),
            )
        )
    return EvaluateAssemblyRequest(
        assembly_id=assembly.id,
        version=assembly.doc_version,
        instances=evaluated,
        mates=[
            EvaluatedMate(
                mate_id=mate.id,
                order_index=mate.order_index,
                mate=MATE_ADAPTER.validate_python(mate.params),
            )
            for mate in mates
        ],
        patterns=[
            EvaluatedPattern(
                pattern_id=row.id,
                order_index=row.order_index,
                pattern=PATTERN_ADAPTER.validate_python(row.params),
            )
            for row in await ordered_patterns(session, assembly.id)
        ],
        mirrors=[
            EvaluatedMirror(
                mirror_id=row.id,
                order_index=row.order_index,
                mirror=ComponentMirror.model_validate(row.params),
            )
            for row in await ordered_mirrors(session, assembly.id)
        ],
        part_copies=await copies_shown(session, assembly, _parts_shown(instances)),
    )


# --- assembly routes --------------------------------------------------------------


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_assembly(
    request: AssemblyCreate, owner_id: Principal, session: SessionDep
) -> AssemblyResponse:
    """Create an assembly (201; 409 on a duplicate name IN ITS FOLDER).

    ``folder_id`` files it on creation (#WS2) — see :func:`documents.parts.
    create_part` for why filing is part of the create rather than a second call.
    """
    await resolve_destination(session, owner_id, request.folder_id, "assembly")
    assembly = db.Assembly(
        owner_id=owner_id,
        name=request.name,
        folder_id=request.folder_id,
        length_unit=request.length_unit,
        decimal_places=stored_places(request.decimal_places),
        **size_display_of(request),
    )
    session.add(assembly)
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise ConflictError(
            f"An assembly named {request.name!r} already exists.",
            code="assembly_name_taken",
        ) from None
    _logger.info(
        "assembly_created", assembly_id=str(assembly.id), owner_id=str(owner_id)
    )
    return AssemblyResponse.model_validate(assembly)


@router.get("")
async def list_assemblies(
    owner_id: Principal, session: SessionDep
) -> AssemblyListResponse:
    """The caller's assemblies, oldest first (deterministic id tiebreak)."""
    result = await session.execute(
        select(db.Assembly)
        .where(db.Assembly.owner_id == owner_id, db.Assembly.design_id.is_(None))
        .order_by(db.Assembly.created_at, db.Assembly.id)
    )
    rows = list(result.scalars())
    held = await component_counts(session, owner_id)
    items: list[AssemblyListItem] = []
    for row in rows:
        components, linked = held.get(row.id, (0, 0))
        items.append(
            AssemblyListItem(
                **dict(AssemblyResponse.model_validate(row)),
                component_count=components,
                linked_count=linked,
            )
        )
    return AssemblyListResponse(assemblies=items)


@router.get("/{assembly_id}")
async def get_assembly(
    assembly_id: uuid.UUID, owner_id: Principal, session: SessionDep
) -> AssemblyGraphResponse:
    """One owned assembly with its full instance + mate graph (uniform 404)."""
    assembly = await get_owned_assembly(session, owner_id, assembly_id)
    return await graph_response(session, assembly)


@router.get("/{assembly_id}/evaluation-request")
async def get_assembly_evaluation_request(
    assembly_id: uuid.UUID, owner_id: Principal, session: SessionDep
) -> EvaluateAssemblyRequest:
    """The evaluation-ready assembly graph (design §4/§7), for the gateway to forward
    to the geometry service verbatim.

    The assembly sibling of ``GET /parts/{id}/evaluation-request``: documents resolves
    the instance + mate graph + each instanced part's rollback-applied feature prefix
    into the :class:`EvaluateAssemblyRequest` geometry solves (uniform 404 for an
    unknown / foreign assembly). Kernel-free — pure INTENT crosses the boundary
    (CLAUDE.md). The gateway threads this into an assembly-kind drawing view's
    ``ComposeDrawingRequest.assembly`` so the view projects the SOLVED assembly compound
    (§7), then folds the per-view HLR edges into the sheet exactly as a part view.
    """
    assembly = await get_owned_assembly(session, owner_id, assembly_id)
    return await build_evaluate_assembly_request(session, assembly)


@router.get("/{assembly_id}/bom")
async def get_assembly_bom(
    assembly_id: uuid.UUID,
    owner_id: Principal,
    session: SessionDep,
    pattern_count: Annotated[
        list[str] | None,
        Query(
            description="'<pattern id>:<count>' for each hole-driven pattern "
            "whose count geometry resolved (the gateway sets these); a "
            "hole-driven pattern without one counts its seeds only and is "
            "listed in `unresolved_patterns`.",
        ),
    ] = None,
) -> AssemblyBomResponse:
    """The assembly's bill of materials: top level, indented and parts only.

    A pure read model (:mod:`documents.bom`): ``lines`` groups the assembly's
    DIRECT instances (a sub-assembly is one line), ``indented`` opens each
    sub-assembly beneath its line, and ``parts_only`` counts every part at every
    level. A referenced document deleted while still instanced is reported as a
    ``missing`` line with a null name, never a 500. Uniform 404. Component
    pattern copies count as instances of their seed's document (ASM-A3).
    """
    assembly = await get_owned_assembly(session, owner_id, assembly_id)
    return await assembly_bom(
        session, assembly, parse_pattern_counts(pattern_count or [])
    )


@router.patch("/{assembly_id}")
async def update_assembly(
    assembly_id: uuid.UUID,
    request: AssemblyUpdate,
    owner_id: Principal,
    session: SessionDep,
) -> AssemblyResponse:
    """Rename and/or re-unit an assembly (bumps ``doc_version``; 409 on a name
    clash).

    Changing ``length_unit`` is a document edit (docs/design/units.md §U1) —
    metadata only, storage stays canonical mm — and bumps ``doc_version`` like
    any header mutation. Unlike a part rename (outside UR1 history), this IS a
    UR3 history event — the snapshot state carries the mutable header fields,
    so undo restores them (docs/design/undo-redo.md UR3).
    """
    if (
        request.name is None
        and request.length_unit is None
        and request.mass_unit is None
        and request.decimal_places is None
        and all(getattr(request, name) is None for name in SIZE_DISPLAY)
    ):
        raise ValidationApiError(
            "Provide at least one of name, length_unit, mass_unit, decimal_places, "
            "size_display, fraction_denominator or significant_digits.",
            code="empty_assembly_update",
        )
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    ensure_fresh(assembly, request.expected_version)
    pre_op = await ASSEMBLY_HISTORY.baseline_state(session, assembly)
    # The step to undo to must hold these settings as they are now; one written
    # before they were part of the history does not.
    await ASSEMBLY_HISTORY.amend_head(session, assembly)
    if request.name is not None:
        assembly.name = request.name
    if request.length_unit is not None:
        assembly.length_unit = request.length_unit
    if request.mass_unit is not None:
        assembly.mass_unit = request.mass_unit
    if request.decimal_places is not None:
        assembly.decimal_places = stored_places(request.decimal_places)
    for name, value in size_display_changes(request, assembly).items():
        setattr(assembly, name, value)
    assembly.doc_version += 1
    try:
        # record() flushes while serializing, so a duplicate-name violation can
        # surface here as well as at commit — both map to the friendly 409.
        await ASSEMBLY_HISTORY.record(session, assembly, pre_op)
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise ConflictError(
            f"An assembly named {request.name!r} already exists.",
            code="assembly_name_taken",
        ) from None
    _logger.info(
        "assembly_updated",
        assembly_id=str(assembly.id),
        doc_version=assembly.doc_version,
    )
    return AssemblyResponse.model_validate(assembly)


@router.delete("/{assembly_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_assembly(
    assembly_id: uuid.UUID, owner_id: Principal, session: SessionDep
) -> None:
    """Delete an owned assembly; 409 when instanced as a sub-assembly elsewhere.

    The assembly→instances/mates CASCADE removes its own graph. A 409-with-
    dependents pre-check (design §1.2, mirroring the part 409) refuses the
    delete while ANOTHER assembly still instances this one as a sub-assembly,
    listing the referencing assemblies.

    The design's own parts go with it, for good (docs/design/one-file); a client
    names them first (``own_parts`` of the graph). So the same 409 refuses it
    while another assembly or a drawing shows ONE OF THEM. The locks close the
    gap between that check and the delete: a reference being made meanwhile
    either is committed first and seen, or finds the document gone.
    """
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    await serialize_owner_writes(session, owner_id)
    parts = await own_parts(session, assembly_id, for_update=True)
    await reject_if_instanced(
        session,
        assembly_id,
        owner_id,
        code="assembly_has_dependents",
        own_part_ids=[part.id for part in parts],
    )
    for part in parts:
        await session.delete(part)
    await session.flush()  # the design's row may go only once none is left
    await session.delete(assembly)
    await session.commit()
    _logger.info(
        "assembly_deleted",
        assembly_id=str(assembly_id),
        owner_id=str(owner_id),
        own_parts=len(parts),
    )


# --- instance routes --------------------------------------------------------------


@router.post("/{assembly_id}/instances", status_code=status.HTTP_201_CREATED)
async def create_instance(
    assembly_id: uuid.UUID,
    request: InstanceCreate,
    owner_id: Principal,
    session: SessionDep,
) -> InstanceMutationResponse:
    """Add an instance referencing a part / sub-assembly (append at the tip).

    Enforces cross-document integrity (§1.2): the referenced document must exist
    and belong to the caller (else ``ref_document_not_found`` 422), and a
    sub-assembly reference must not create a cycle (``assembly_cycle`` 422 —
    walked here, never a stack overflow at eval).
    """
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    ensure_fresh(assembly, request.expected_version)

    # Only a sub-assembly edge can close a cycle; serialize those per owner
    # (Postgres) before the read-then-write acyclicity walk so two concurrent
    # reciprocal adds can't each miss the other's uncommitted edge (TOCTOU).
    if request.ref_document_kind == "assembly":
        await serialize_owner_writes(session, owner_id)

    if not await referenced_document_exists(
        session, owner_id, request.ref_document_id, request.ref_document_kind
    ):
        raise ValidationApiError(
            f"Referenced {request.ref_document_kind} {request.ref_document_id} "
            "does not exist.",
            code="ref_document_not_found",
            details={
                "ref_document_id": str(request.ref_document_id),
                "ref_document_kind": request.ref_document_kind,
            },
        )
    if request.ref_document_kind == "assembly":
        await _reject_cycle_or_overflow(
            session, owner_id, assembly, request.ref_document_id
        )
    # Every insert, part or sub-assembly, grows this assembly and every
    # assembly containing it: each must stay within the size and depth bounds.
    await reject_oversize(
        session,
        owner_id,
        assembly_id,
        adding=(request.ref_document_kind, request.ref_document_id),
    )

    pre_op = await ASSEMBLY_HISTORY.baseline_state(session, assembly)
    position = await _count(session, db.Instance, assembly_id)
    # Write-side twin of the EvaluateAssemblyRequest `max_length=
    # MAX_ASSEMBLY_INSTANCES` parse bound (audit G2): an assembly must never
    # accumulate a graph the evaluation contract rejects, or every later
    # evaluate/export read would fail constructing the DTO.
    if position >= MAX_ASSEMBLY_INSTANCES:
        raise ValidationApiError(
            f"An assembly holds at most {MAX_ASSEMBLY_INSTANCES} instances "
            "(per-request work bound); delete instances before adding more.",
            code="instance_limit_exceeded",
            details={"max_instances": MAX_ASSEMBLY_INSTANCES},
        )
    instance = db.Instance(
        id=uuid.uuid4(),
        assembly_id=assembly_id,
        ref_document_id=request.ref_document_id,
        ref_document_kind=request.ref_document_kind,
        ref_pinned_version=None,  # v1 tracks tip (§1.3)
        name=request.name,
        grounded=request.grounded,
        placement=request.placement.model_dump(mode="json"),
        order_index=position,
    )
    session.add(instance)
    assembly.doc_version += 1
    await ASSEMBLY_HISTORY.record(session, assembly, pre_op)
    await session.commit()
    _logger.info(
        "instance_created",
        assembly_id=str(assembly_id),
        instance_id=str(instance.id),
        ref_document_id=str(instance.ref_document_id),
        doc_version=assembly.doc_version,
    )
    return InstanceMutationResponse(
        instance=_instance_response(instance), doc_version=assembly.doc_version
    )


@router.patch("/{assembly_id}/instances/{instance_id}")
async def update_instance(
    assembly_id: uuid.UUID,
    instance_id: uuid.UUID,
    request: InstanceUpdate,
    owner_id: Principal,
    session: SessionDep,
) -> InstanceMutationResponse:
    """Re-place / rename / (un)ground / release / reorder (bumps ``doc_version``).

    Re-pointing the referenced document is deliberately NOT an update (it
    changes the graph edge the acyclicity walk sees) — delete + recreate.
    """
    if (
        request.name is None
        and request.placement is None
        and request.grounded is None
        and request.order_index is None
        and request.release is None
    ):
        raise ValidationApiError(
            "Provide at least one of name, placement, grounded, release or "
            "order_index.",
            code="empty_instance_update",
        )
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    ensure_fresh(assembly, request.expected_version)
    instance = await get_instance(session, assembly, instance_id)
    pre_op = await ASSEMBLY_HISTORY.baseline_state(session, assembly)

    if request.name is not None:
        before = {instance.id: instance.name}
        instance.name = request.name
        await parts_follow(session, assembly_id, before)
    if request.release:
        instance.hold = None
    if request.placement is not None or request.grounded:
        refuse_held(instance)
    if request.placement is not None:
        instance.placement = request.placement.model_dump(mode="json")
    if request.grounded is not None:
        instance.grounded = request.grounded
    if request.order_index is not None:
        await _reorder_instance(session, assembly_id, instance, request.order_index)

    assembly.doc_version += 1
    await ASSEMBLY_HISTORY.record(session, assembly, pre_op)
    await session.commit()
    _logger.info(
        "instance_updated",
        assembly_id=str(assembly_id),
        instance_id=str(instance_id),
        doc_version=assembly.doc_version,
    )
    return InstanceMutationResponse(
        instance=_instance_response(instance), doc_version=assembly.doc_version
    )


async def _reorder_instance(
    session: AsyncSession,
    assembly_id: uuid.UUID,
    instance: db.Instance,
    new_index: int,
) -> None:
    """Move *instance* to *new_index*, renumbering the rest dense 0..n-1.

    Two-phase through a disjoint range (final+offset → final) so no per-row
    state is ever duplicated under IMMEDIATE unique checking (the reorder-
    features posture)."""
    instances = await ordered_instances(session, assembly_id)
    ids = [row.id for row in instances]
    ids.remove(instance.id)
    clamped = max(0, min(new_index, len(ids)))
    ids.insert(clamped, instance.id)
    if [row.id for row in instances] == ids:
        return  # no-op: already in the requested position
    final_index = {row_id: i for i, row_id in enumerate(ids)}
    offset = len(ids)
    for row_id in ids:
        await session.execute(
            update(db.Instance)
            .where(db.Instance.id == row_id)
            .values(order_index=final_index[row_id] + offset)
        )
    for row_id in ids:
        await session.execute(
            update(db.Instance)
            .where(db.Instance.id == row_id)
            .values(order_index=final_index[row_id])
        )


@router.delete("/{assembly_id}/instances/{instance_id}")
async def delete_instance(
    assembly_id: uuid.UUID,
    instance_id: uuid.UUID,
    expected_version: Annotated[
        int,
        Query(ge=0, description="Optimistic-concurrency guard (design §1.2)"),
    ],
    owner_id: Principal,
    session: SessionDep,
) -> AssemblyGraphResponse:
    """Remove an instance; also removes mates that reference it (bumps version).

    A mate is a constraint EDGE, meaningless without both endpoints — so
    deleting an instance cascades to the mates naming it (documents-side, since
    the mate's instance refs live in JSONB, not a DB FK). Both instances and
    mates are renumbered dense. Returns the updated graph (the client's new
    ``doc_version``)."""
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    ensure_fresh(assembly, expected_version)
    instance = await get_instance(session, assembly, instance_id)
    pre_op = await ASSEMBLY_HISTORY.baseline_state(session, assembly)

    await remove_instances(session, owner_id, assembly_id, [instance.id])
    assembly.doc_version += 1
    await ASSEMBLY_HISTORY.record(session, assembly, pre_op)
    await session.commit()
    _logger.info(
        "instance_deleted",
        assembly_id=str(assembly_id),
        instance_id=str(instance_id),
        doc_version=assembly.doc_version,
    )
    return await graph_response(session, assembly)


# --- mate routes ------------------------------------------------------------------


@router.post("/{assembly_id}/mates", status_code=status.HTTP_201_CREATED)
async def create_mate(
    assembly_id: uuid.UUID,
    request: MateCreate,
    owner_id: Principal,
    session: SessionDep,
) -> MateMutationResponse:
    """Add a mate (append at the tip). Every instance it names must belong to
    this assembly (``mate_instance_unknown`` 422 otherwise)."""
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    ensure_fresh(assembly, request.expected_version)
    await ensure_mate_members(session, owner_id, assembly_id, request.mate)
    await reject_out_of_limits(session, assembly_id, request.mate, None)

    pre_op = await ASSEMBLY_HISTORY.baseline_state(session, assembly)
    position = await _count(session, db.Mate, assembly_id)
    # Write-side twin of the `max_length=MAX_ASSEMBLY_MATES` parse bound
    # (audit G2) — same rationale as the instance cap above.
    if position >= MAX_ASSEMBLY_MATES:
        raise ValidationApiError(
            f"An assembly holds at most {MAX_ASSEMBLY_MATES} mates "
            "(per-request work bound); delete mates before adding more.",
            code="mate_limit_exceeded",
            details={"max_mates": MAX_ASSEMBLY_MATES},
        )
    mate = db.Mate(
        id=uuid.uuid4(),
        assembly_id=assembly_id,
        order_index=position,
        type=request.mate.type,
        params=request.mate.model_dump(mode="json"),
    )
    session.add(mate)
    assembly.doc_version += 1
    await ASSEMBLY_HISTORY.record(session, assembly, pre_op)
    await session.commit()
    _logger.info(
        "mate_created",
        assembly_id=str(assembly_id),
        mate_id=str(mate.id),
        mate_type=mate.type,
        doc_version=assembly.doc_version,
    )
    return MateMutationResponse(
        mate=mate_response(mate), doc_version=assembly.doc_version
    )


@router.delete("/{assembly_id}/mates/{mate_id}")
async def delete_mate(
    assembly_id: uuid.UUID,
    mate_id: uuid.UUID,
    expected_version: Annotated[
        int,
        Query(ge=0, description="Optimistic-concurrency guard (design §1.2)"),
    ],
    owner_id: Principal,
    session: SessionDep,
) -> AssemblyGraphResponse:
    """Remove a mate; renumbers the rest dense (bumps ``doc_version``)."""
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    ensure_fresh(assembly, expected_version)
    mate = await get_mate(session, assembly, mate_id)
    pre_op = await ASSEMBLY_HISTORY.baseline_state(session, assembly)

    deleted_index = mate.order_index
    await session.delete(mate)
    await session.flush()
    await _shift_down(session, db.Mate, assembly_id, deleted_index + 1)
    assembly.doc_version += 1
    await ASSEMBLY_HISTORY.record(session, assembly, pre_op)
    await session.commit()
    _logger.info(
        "mate_deleted",
        assembly_id=str(assembly_id),
        mate_id=str(mate_id),
        doc_version=assembly.doc_version,
    )
    return await graph_response(session, assembly)


# --- undo / redo (docs/design/undo-redo.md UR3) -----------------------------------


async def _reject_restore_integrity_violations(
    session: AsyncSession,
    owner_id: uuid.UUID,
    assembly_id: uuid.UUID,
    note: Mapping[str, Any],
) -> None:
    """Post-restore cross-document integrity pass (UR3 review fix).

    A restore re-enters the assembly graph, so it must uphold the SAME
    write-time invariants every other write path enforces (§1.2) — the world
    may have legally moved since the snapshot was taken:

    - a restored instance's referenced document may have been DELETED since
      (``reject_if_instanced`` only guards live instance rows, deliberately —
      snapshots never block a delete), which would leave a dangling
      ``ref_document_id``;
    - a restored sub-assembly edge may CLOSE A CYCLE with edges added since
      (the reviewer's repro: record A→B, delete it, add B→A, undo → A→B→A),
      violating the load-bearing write-time acyclicity invariant.

    Runs over the restored-but-uncommitted state, under the same per-owner
    advisory lock as :func:`create_instance` when any sub-assembly edge is
    involved (so a restore can't race a concurrent reciprocal add past the
    walk). On violation: roll back — cursor, ring and ``doc_version`` all
    unmoved, the snapshot stays restorable once the conflict is resolved —
    and raise a single typed 409 ``assembly_restore_conflict`` whose
    ``details.reason`` names the failed check (``ref_document_not_found`` /
    ``assembly_cycle``, the live write paths' codes) plus the offending ids.
    One code (not the write paths' 422s) because this is a conflict between
    HISTORY and the current world, not a bad request — the client's move is
    to resolve the named conflict, not to fix its payload.
    """
    instances = await ordered_instances(session, assembly_id)
    if any(row.ref_document_kind == "assembly" for row in instances):
        await serialize_owner_writes(session, owner_id)
    await hold_parts(session, assembly_id, note)
    # Each document once, however many components show it.
    distinct = {row.ref_document_id: row for row in reversed(instances)}
    for row in sorted(distinct.values(), key=lambda row: row.ref_document_id.bytes):
        if not await referenced_document_exists(
            session, owner_id, row.ref_document_id, row.ref_document_kind
        ):
            details = {
                "reason": "ref_document_not_found",
                "instance_id": str(row.id),
                "ref_document_id": str(row.ref_document_id),
                "ref_document_kind": row.ref_document_kind,
            }
            await session.rollback()
            raise ConflictError(
                "Restoring this history step would reference a document that "
                "no longer exists.",
                code="assembly_restore_conflict",
                details=details,
            )
    for row in distinct.values():
        if row.ref_document_kind == "assembly" and await _reaches(
            session, row.ref_document_id, assembly_id
        ):
            details = {
                "reason": "assembly_cycle",
                "instance_id": str(row.id),
                "ref_document_id": str(row.ref_document_id),
            }
            await session.rollback()
            raise ConflictError(
                "Restoring this history step would make the assembly contain "
                "itself (directly or through a sub-assembly chain).",
                code="assembly_restore_conflict",
                details=details,
            )
    # Acyclic now, so the bounds can be counted: the restored instances must
    # not put this assembly, or one containing it, past them.
    try:
        await reject_oversize(session, owner_id, assembly_id)
    except ValidationApiError as exc:
        await session.rollback()
        raise ConflictError(
            "Restoring this history step would put an assembly past the size "
            "or nesting bound.",
            code="assembly_restore_conflict",
            details={"reason": exc.code},
        ) from None


async def _restore_history_step(
    assembly_id: uuid.UUID,
    request: AssemblyUndoRedoRequest,
    owner_id: uuid.UUID,
    session: AsyncSession,
    direction: Direction,
) -> AssemblyGraphResponse:
    """Shared undo/redo body — the assembly sibling of the part's.

    Undo/redo ARE document edits: the same OCC guard as every other assembly
    write (stale → 422), a ``doc_version`` bump, and the restored graph in
    the response so the client re-renders (and re-evaluates) authoritatively.

    Boundary shape — undo at the ring's floor / redo at its top is a CLEAN
    no-op per the design ("clean no-ops, not errors"): 200 with the CURRENT
    graph, ``doc_version`` untouched, nothing committed. The UI disables the
    controls via ``can_undo``/``can_redo`` on this same response, so a click
    racing a just-changed history state lands harmlessly here and resyncs.

    Restoring a snapshotted assembly ``name`` (the header rides in UR3
    snapshots — see :mod:`documents.assembly_history`) can collide with a
    name taken since; that surfaces as the same friendly
    ``assembly_name_taken`` 409 the PATCH itself uses. Cross-document
    integrity (dangling refs / cycles) is re-checked post-restore —
    :func:`_reject_restore_integrity_violations` (409
    ``assembly_restore_conflict``).
    """
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    ensure_fresh(assembly, request.expected_version)
    before = {row.id: row.name for row in await ordered_instances(session, assembly_id)}
    notice: str | None = None
    if await ASSEMBLY_HISTORY.restore_adjacent(session, assembly, direction):
        try:
            # Inside the try: the first SELECT autoflushes the restored header, so
            # a name collision can surface HERE, not just at commit.
            note = await ASSEMBLY_HISTORY.note_of_step(session, assembly, direction)
            await _reject_restore_integrity_violations(
                session, owner_id, assembly_id, note
            )
            notice = await cross_back(session, assembly, note, direction)
            await parts_follow(session, assembly_id, before)
            assembly.doc_version += 1
            await session.commit()
        except IntegrityError:
            await session.rollback()
            # Assumption (reviewed 2026-07-18; re-checked at #WS2): the only
            # constraint a restore can violate at flush/commit is the assembly
            # name's uniqueness — now the per-folder pair
            # (uq_assemblies_folder_name / uq_assemblies_unfiled_name), which
            # narrows what can collide rather than widening it —
            # instances/mates were bulk-replaced with internally-consistent
            # snapshot rows and cross-document refs are checked by the
            # integrity pass above. Revisit if the snapshot state ever grows
            # a new constrained surface.
            raise ConflictError(
                "Restoring this history step would collide with an existing "
                "assembly name.",
                code="assembly_name_taken",
            ) from None
        _logger.info(
            "history_restored",
            assembly_id=str(assembly.id),
            direction=direction,
            history_cursor=assembly.history_cursor,
            doc_version=assembly.doc_version,
        )
    graph = await graph_response(session, assembly)
    return graph if notice is None else graph.model_copy(update={"notice": notice})


@router.post("/{assembly_id}/undo")
async def undo(
    assembly_id: uuid.UUID,
    request: AssemblyUndoRedoRequest,
    owner_id: Principal,
    session: SessionDep,
) -> AssemblyGraphResponse:
    """Restore the previous history snapshot VERBATIM (ids preserved).

    Clean no-op at the baseline; stale ``expected_version`` → 422.
    """
    return await _restore_history_step(assembly_id, request, owner_id, session, "undo")


@router.post("/{assembly_id}/redo")
async def redo(
    assembly_id: uuid.UUID,
    request: AssemblyUndoRedoRequest,
    owner_id: Principal,
    session: SessionDep,
) -> AssemblyGraphResponse:
    """Restore the next history snapshot VERBATIM (ids preserved).

    Clean no-op at the top of the ring; stale ``expected_version`` → 422.
    """
    return await _restore_history_step(assembly_id, request, owner_id, session, "redo")
