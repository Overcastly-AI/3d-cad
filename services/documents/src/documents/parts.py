"""``/api/v1/parts`` — parts CRUD, owner-scoped by the forwarded principal.

Trust model (BACKLOG #6 "stub principal / soft auth dependency"): documents
is an INTERNAL service — apps/web talks only to the gateway (CLAUDE.md
service boundaries), which authenticates the caller from a verified JWT and
forwards the user id in the ``X-Loft-User`` header. Documents trusts that
header as the owner principal; a request without it (misconfigured caller,
never a browser) is a 401. Real credential enforcement lives at the gateway.

Ownership is a visibility boundary: foreign or unknown part ids are a uniform
404 (``part_not_found``), so responses never reveal whether someone else's
part exists.
"""

import uuid
from collections.abc import Collection
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, status
from loft_wire.drawings import SectionViewParams
from loft_wire.features import FeatureRef
from loft_wire.looks import LOOK_KEYS
from loft_wire.materials import EMPTY_MATERIAL_ASSIGNMENT
from loft_wire.parts import (
    PRINCIPAL_HEADER,
    PartCreate,
    PartEvalScope,
    PartEvaluationRecord,
    PartListResponse,
    PartResponse,
    PartUpdate,
)
from loft_wire.workspace import DocumentDependent, DocumentDependents
from py_kit import (
    ConflictError,
    NotFoundError,
    UnauthorizedError,
    ValidationApiError,
    get_logger,
)
from py_kit.db import SessionDep
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from documents import history
from documents.component_names import component_follows, design_to_rename_in
from documents.db import Assembly, Drawing, Feature, Instance, Part, Sheet, View
from documents.db_document_settings import (
    SIZE_DISPLAY,
    size_display_changes,
    size_display_of,
    stored_places,
)
from documents.filing import resolve_destination

_logger = get_logger("documents.parts")

router = APIRouter(prefix="/api/v1/parts", tags=["parts"])


def get_principal(
    principal: Annotated[
        str | None,
        Header(
            alias=PRINCIPAL_HEADER,
            description="Authenticated user id, forwarded by the gateway "
            "(documents is internal and trusts this header).",
        ),
    ] = None,
) -> uuid.UUID:
    """Resolve the gateway-forwarded principal header to an owner id (401s)."""
    if principal is None:
        raise UnauthorizedError(
            f"Missing {PRINCIPAL_HEADER} principal header.", code="missing_principal"
        )
    try:
        return uuid.UUID(principal)
    except ValueError:
        raise UnauthorizedError(
            f"Malformed {PRINCIPAL_HEADER} principal header.",
            code="invalid_principal",
        ) from None


Principal = Annotated[uuid.UUID, Depends(get_principal)]


async def get_owned_part(
    session: AsyncSession,
    owner_id: uuid.UUID,
    part_id: uuid.UUID,
    *,
    for_update: bool = False,
) -> Part:
    """The owner's part, or a uniform 404 (unknown id == foreign id).

    ``for_update`` row-locks the part (Postgres) so concurrent tree mutations
    serialize on the part row — the ``tree_version`` bump is then race-free.
    SQLAlchemy's SQLite dialect ignores FOR UPDATE (single-writer anyway).
    """
    part = await session.get(Part, part_id, with_for_update=for_update or None)
    if part is None or part.owner_id != owner_id:
        raise NotFoundError("Part not found.", code="part_not_found")
    return part


async def get_owned_assembly(
    session: AsyncSession,
    owner_id: uuid.UUID,
    assembly_id: uuid.UUID,
    *,
    for_update: bool = False,
) -> Assembly:
    """The owner's assembly, or a uniform 404 (unknown id == foreign id).

    The assembly sibling of :func:`get_owned_part` (docs/design/assemblies.md
    §1.1 reuses the part model's PATTERNS). ``for_update`` row-locks the
    assembly (Postgres) so concurrent instance/mate mutations serialize on the
    assembly row — the ``doc_version`` bump is then race-free. SQLAlchemy's
    SQLite dialect ignores FOR UPDATE (single-writer anyway). ``key_share``: the
    lock order in :mod:`documents.own_parts`.
    """
    assembly = await session.get(
        Assembly,
        assembly_id,
        with_for_update={"key_share": True} if for_update else None,
    )
    if assembly is None or assembly.owner_id != owner_id:
        raise NotFoundError("Assembly not found.", code="assembly_not_found")
    return assembly


async def get_owned_drawing(
    session: AsyncSession,
    owner_id: uuid.UUID,
    drawing_id: uuid.UUID,
    *,
    for_update: bool = False,
) -> Drawing:
    """The owner's drawing, or a uniform 404 (unknown id == foreign id).

    The drawing sibling of :func:`get_owned_part` / :func:`get_owned_assembly`
    (docs/design/drawings.md §2.1 reuses the part/assembly PATTERNS).
    ``for_update`` row-locks the drawing (Postgres) so concurrent sheet/view/
    dimension/annotation mutations serialize on the drawing row — the
    ``doc_version`` bump is then race-free. SQLAlchemy's SQLite dialect ignores
    FOR UPDATE (single-writer anyway).
    """
    drawing = await session.get(Drawing, drawing_id, with_for_update=for_update or None)
    if drawing is None or drawing.owner_id != owner_id:
        raise NotFoundError("Drawing not found.", code="drawing_not_found")
    return drawing


async def referenced_document_exists(
    session: AsyncSession,
    owner_id: uuid.UUID,
    ref_document_id: uuid.UUID,
    ref_document_kind: str,
) -> bool:
    """Does the referenced part / assembly exist AND belong to the caller?

    Owner-scoped (design §1.2/§2.2): you may only reference your OWN
    parts/assemblies, so a foreign or unknown id is treated identically (no
    existence oracle across owners). The reference is app-enforced by the caller
    (an assembly instance or a drawing view), NOT a DB FK — it must survive the
    referenced doc's independent lifecycle. Shared by ``documents.assemblies``
    (instances) and ``documents.drawings`` (views) so the check lives once (DRY).

    A part that belongs to a design counts like any other: another assembly or a
    drawing of the same user may show it, and then the design cannot be deleted.
    The part's row is held (shared) until the caller commits, so a delete of it
    either is seen here or waits and sees the reference made here. An assembly's
    is not: :func:`documents.assemblies.serialize_owner_writes` orders those.
    """
    model: type[Part] | type[Assembly] = (
        Part if ref_document_kind == "part" else Assembly
    )
    query = select(model.id).where(
        model.id == ref_document_id, model.owner_id == owner_id
    )
    if model is Part:
        query = query.with_for_update(read=True)
    return (await session.execute(query)).first() is not None


async def reject_if_instanced(
    session: AsyncSession,
    document_id: uuid.UUID,
    owner_id: uuid.UUID,
    *,
    code: str,
    own_part_ids: Collection[uuid.UUID] = (),
) -> None:
    """409-with-dependents when a document is still referenced (design §1.2/§2.2).

    The cross-document analogue of ``feature_dependencies``' friendly 409: a
    part/sub-assembly still instanced by an assembly, OR a part/assembly still
    projected by a drawing VIEW, cannot be deleted out from under its dependents.
    Lists the referencing documents (id + name + kind) so the caller can re-point
    or remove those references first. Shared by the part delete
    (:func:`delete_part`), the assembly delete (``documents.assemblies``), and the
    drawing-view dependency (``documents.drawings``) so the pre-check is defined
    once (DRY). Assembly INSTANCES and drawing VIEWS are BOTH surfaced (a part may
    be instanced in an assembly and projected in a drawing at once).

    Owner-scoped (``owner_id`` on both the referencing assembly and drawing):
    references are same-owner enforced at write time, so this only ever surfaces
    the caller's OWN documents — scoping the joins is defense-in-depth so the
    409's ``details.dependents`` can never leak a foreign id/name should
    cross-owner references (shared/public parts) ever be introduced.

    *own_part_ids* are the parts that would go with a design *document_id*: what
    another document uses of them refuses the delete too. The design's own
    components do not.
    """
    going = [document_id, *own_part_ids]
    assembly_deps = (
        await session.execute(
            select(Assembly.id, Assembly.name)
            .join(Instance, Instance.assembly_id == Assembly.id)
            .where(
                Instance.ref_document_id.in_(going),
                Assembly.owner_id == owner_id,
                Assembly.id != document_id,
            )
            .distinct()
            .order_by(Assembly.name)
        )
    ).all()
    drawing_deps = (
        await session.execute(
            select(Drawing.id, Drawing.name)
            .join(Sheet, Sheet.drawing_id == Drawing.id)
            .join(View, View.sheet_id == Sheet.id)
            .where(
                View.ref_document_id.in_(going),
                Drawing.owner_id == owner_id,
            )
            .distinct()
            .order_by(Drawing.name)
        )
    ).all()
    # Built through the shared DTO (loft_wire.workspace) rather than as a
    # hand-shaped dict: the delete routes DOCUMENT that model as their 409
    # response, so the browser reads `details.dependents` as a generated type.
    # An ad-hoc dict here and a typed reader there is exactly how the two drift.
    dependents = DocumentDependents(
        dependents=[
            DocumentDependent(id=dep_id, name=name, kind="assembly")
            for dep_id, name in assembly_deps
        ]
        + [
            DocumentDependent(id=dep_id, name=name, kind="drawing")
            for dep_id, name in drawing_deps
        ]
    )
    if dependents.dependents:
        raise ConflictError(
            f"Document is referenced by {len(dependents.dependents)} document(s); "
            "remove those references first.",
            code=code,
            details=dependents.model_dump(mode="json"),
        )


async def reject_if_in_design(session: AsyncSession, part: Part) -> None:
    """409 ``part_in_design``, naming the design, for what an own part refuses:
    being deleted or filed apart from it. It goes with its component."""
    if part.design_id is None:
        return
    design = await session.get_one(Assembly, part.design_id)
    shown = await session.scalar(
        select(Instance.id)
        .where(Instance.assembly_id == design.id, Instance.ref_document_id == part.id)
        .limit(1)
    )
    raise ConflictError(
        f"{part.name} is a part of {design.name}. Open {design.name} to change "
        "what it holds."
        if shown is not None
        else f"{part.name} was already deleted from {design.name}, which keeps it "
        f"for undo. It goes when {design.name} is deleted.",
        code="part_in_design",
        details=DocumentDependents(
            dependents=[
                DocumentDependent(id=design.id, name=design.name, kind="assembly")
            ]
        ).model_dump(mode="json"),
    )


async def section_view_feature_refs(
    session: AsyncSession, owner_id: uuid.UUID, part_id: uuid.UUID
) -> list[tuple[uuid.UUID, str, uuid.UUID]]:
    """Feature-level cross-document drawing dependencies of *part_id*.

    A section view specifies its cutting plane by DATUM REFERENCE
    (:class:`~loft_wire.drawings.SectionViewParams`); when that reference is
    a ``FeatureRef`` it names a specific datum FEATURE of the referenced part, so
    the view breaks if that feature is deleted OR removed by an undo/redo restore
    (audit P2 #16). Returns ``(drawing_id, drawing_name, referenced_feature_id)``
    for every section view of a drawing owned by *owner_id* whose plane is such a
    FeatureRef into *part_id*.

    The SINGLE source of truth for that dependency, so the feature-delete guard
    and the undo/redo restore guard route through the same detection (DRY — the
    finding's "one guard both paths"). Owner-scoped like
    :func:`reject_if_instanced`; ``section_params`` is inspected in Python
    (not a JSON WHERE) so the check is dialect-identical on SQLite and Postgres.
    """
    rows = (
        await session.execute(
            select(Drawing.id, Drawing.name, View.section_params)
            .join(Sheet, Sheet.drawing_id == Drawing.id)
            .join(View, View.sheet_id == Sheet.id)
            .where(
                View.ref_document_id == part_id,
                View.section_params.is_not(None),
                Drawing.owner_id == owner_id,
            )
            .order_by(Drawing.name)
        )
    ).all()
    refs: list[tuple[uuid.UUID, str, uuid.UUID]] = []
    for drawing_id, drawing_name, section_params in rows:
        if section_params is None:
            continue
        # Reuse the shipped section DTO (never a parallel dict taxonomy): only a
        # FeatureRef cutting plane names a specific feature this part must keep.
        plane = SectionViewParams.model_validate(section_params).plane
        if isinstance(plane, FeatureRef):
            refs.append((drawing_id, drawing_name, plane.feature_id))
    return refs


async def evaluated_scope(session: AsyncSession, part: Part) -> PartEvalScope:
    """Does the travel stop hold any feature out of what an evaluate runs?

    ``"rolled_back"`` when at least one feature sits AFTER the rollback bar —
    i.e. the evaluation prefix (:func:`documents.features.evaluation_prefix`,
    which applies the bar per feature-tree.md §3) is shorter than the tree —
    else ``"whole"``.

    Asked at the DB rather than over a loaded tree because its one caller is the
    record write, which needs a bounded answer and not the whole tree; the rule
    it encodes is the same one ``features._bar_index`` + the prefix filter apply
    on the read path (that module cannot be imported here — it imports THIS
    one). Note what makes both correct: the bar can only move by a tree write,
    and every tree write bumps ``tree_version``, so a live record's scope is
    still the scope its evaluate ran under.

    A bar parked on the LAST feature is ``"whole"``, not ``"rolled_back"``: it
    excludes nothing, so saying otherwise would hedge a part that did fully
    build — the mirror-image dishonesty of the one this exists to fix.
    """
    if part.rollback_feature_id is None:
        return "whole"
    bar_order_index = (
        select(Feature.order_index)
        .where(Feature.id == part.rollback_feature_id)
        .scalar_subquery()
    )
    excluded = await session.scalar(
        select(func.count())
        .select_from(Feature)
        .where(Feature.part_id == part.id, Feature.order_index > bar_order_index)
    )
    return "rolled_back" if excluded else "whole"


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_part(
    request: PartCreate, owner_id: Principal, session: SessionDep
) -> PartResponse:
    """Create a part (201; 409 on a duplicate name IN ITS FOLDER).

    ``folder_id`` files it on creation (#WS2) — one call, so a create-then-move
    pair can never fail between the two and leave the part somewhere the user
    did not put it. The destination is validated by the SAME rule the move route
    applies (:func:`documents.filing.resolve_destination`).
    """
    await resolve_destination(session, owner_id, request.folder_id, "part")
    part = Part(
        owner_id=owner_id,
        name=request.name,
        folder_id=request.folder_id,
        length_unit=request.length_unit,
        decimal_places=stored_places(request.decimal_places),
        **size_display_of(request),
    )
    session.add(part)
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise ConflictError(
            f"A part named {request.name!r} already exists.",
            code="part_name_taken",
        ) from None
    _logger.info("part_created", part_id=str(part.id), owner_id=str(owner_id))
    return PartResponse.model_validate(part)


@router.get("")
async def list_parts(owner_id: Principal, session: SessionDep) -> PartListResponse:
    """The caller's parts, oldest first (deterministic id tiebreak).

    A design's own parts are not in it: the design's row stands for them.
    """
    result = await session.execute(
        select(Part)
        .where(Part.owner_id == owner_id, Part.design_id.is_(None))
        .order_by(Part.created_at, Part.id)
    )
    return PartListResponse(
        parts=[PartResponse.model_validate(part) for part in result.scalars()]
    )


@router.get("/{part_id}")
async def get_part(
    part_id: uuid.UUID, owner_id: Principal, session: SessionDep
) -> PartResponse:
    """One owned part (uniform 404 for unknown/foreign ids)."""
    return PartResponse.model_validate(await get_owned_part(session, owner_id, part_id))


def _copy_id(copy: dict[str, Any]) -> str:
    return str(copy["id"])


def _header_changes(part: Part, request: PartUpdate) -> dict[str, Any]:
    """The columns *request* changes, with their new stored values.

    Each list and the material assignment replace what is stored (materials.md
    §2). One that names nothing is stored as NULL, so "cleared" and "never set"
    are one state. The order of entries keyed by body means nothing, so a list
    that differs only in order is no change; face colors keep theirs.
    """

    def by_body(entries: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
        return sorted(entries or [], key=lambda entry: str(entry["base_feature_id"]))

    changes: dict[str, Any] = {}
    if request.name is not None and request.name != part.name:
        changes["name"] = request.name
    if request.length_unit is not None and request.length_unit != part.length_unit:
        changes["length_unit"] = request.length_unit
    if request.mass_unit is not None and request.mass_unit != part.mass_unit:
        changes["mass_unit"] = request.mass_unit
    if request.decimal_places is not None:
        places = stored_places(request.decimal_places)
        if places != part.decimal_places:
            changes["decimal_places"] = places
    changes.update(size_display_changes(request, part))
    if request.materials is not None:
        new = request.materials.in_use().model_dump(mode="json")
        old = part.materials or EMPTY_MATERIAL_ASSIGNMENT.model_dump(mode="json")
        copies = "custom"
        # A look the part already has may be a newer Loft's; a new one may not.
        held = {(copy["id"], copy["look"]) for copy in old.get(copies, [])}
        for copy in new.get(copies, []):
            if (copy["id"], copy["look"]) not in held and copy["look"] not in LOOK_KEYS:
                raise ValidationApiError(
                    f"There is no look {copy['look']!r}.", code="unknown_look"
                )
        if {
            **new,
            "bodies": by_body(new["bodies"]),
            copies: sorted(new.get(copies, []), key=_copy_id),
        } != {
            **old,
            "bodies": by_body(old.get("bodies")),
            copies: sorted(old.get(copies, []), key=_copy_id),
        }:
            empty = request.materials == EMPTY_MATERIAL_ASSIGNMENT
            changes["materials"] = None if empty else new
    for column, entries in (
        ("body_names", request.body_names),
        ("appearances", request.appearances),
        ("face_appearances", request.face_appearances),
    ):
        if entries is None:
            continue
        rows = [entry.model_dump(mode="json") for entry in entries]
        stored: list[dict[str, Any]] = getattr(part, column) or []
        same = (
            rows == stored
            if column == "face_appearances"
            else by_body(rows) == by_body(stored)
        )
        if not same:
            changes[column] = rows or None
    return changes


@router.patch("/{part_id}")
async def update_part(
    part_id: uuid.UUID,
    request: PartUpdate,
    owner_id: Principal,
    session: SessionDep,
) -> PartResponse:
    """Rename, re-unit and/or re-material a part, or rename its bodies (bumps
    ``tree_version``; 404).

    Changing the display unit is a document edit (docs/design/units.md §U1) —
    it bumps ``tree_version`` like any header mutation but touches no stored
    ``*_mm`` value (storage stays canonical mm). Changing the MATERIAL is a
    different animal (docs/design/materials.md §2): mass is derived from it, so
    the previous evaluate's answer is genuinely out of date and the
    last-evaluate record is deliberately NOT carried forward. Stale
    ``expected_tree_version`` is a 422 (mirroring the feature-tree write guard);
    409 stays reserved for a duplicate-name conflict.
    """
    if (
        request.name is None
        and request.length_unit is None
        and request.mass_unit is None
        and request.decimal_places is None
        and all(getattr(request, name) is None for name in SIZE_DISPLAY)
        and request.materials is None
        and request.body_names is None
        and request.appearances is None
        and request.face_appearances is None
    ):
        raise ValidationApiError(
            "Provide at least one of name, length_unit, mass_unit, "
            "decimal_places, size_display, fraction_denominator, significant_digits, "
            "materials, body_names, appearances or face_appearances.",
            code="empty_part_update",
        )
    design = (
        None
        if request.name is None
        else await design_to_rename_in(session, owner_id, part_id)
    )
    part = await get_owned_part(session, owner_id, part_id, for_update=True)
    if design is not None and part.design_id != design.id:
        design = None  # saved out of the design while this waited for it
    if part.tree_version != request.expected_tree_version:
        raise ValidationApiError(
            "Stale part version: the part changed since it was last read.",
            code="stale_tree_version",
            details={
                "provided": request.expected_tree_version,
                "current": part.tree_version,
            },
        )
    changes = _header_changes(part, request)
    if not changes:
        # The part already says all of this: no version, no undo step, and what
        # was undone can still be redone.
        return PartResponse.model_validate(part)
    # Everything here but the part's name is an edit the user undoes. The name
    # belongs to the document in its folder, as a file name does.
    undoable = bool(changes.keys() - {"name"})
    pre_op = (
        await history.PART_HISTORY.baseline_state(session, part) if undoable else None
    )
    if undoable:
        # The step to undo to must hold these fields as they are now; one written
        # before they were part of the history does not.
        await history.PART_HISTORY.amend_head(session, part)
    evaluated = part.last_eval_tree_version == part.tree_version
    for column, value in changes.items():
        setattr(part, column, value)
    part.tree_version += 1
    if design is not None and "name" in changes:
        await component_follows(session, design, part.id, part.name)
    if undoable:
        await history.PART_HISTORY.record(session, part, pre_op)
    if evaluated and "materials" not in changes:
        # Carry a CURRENT last-evaluate record forward (feature-tree.md §4.4a): a
        # name, a unit (units.md §U1), a body name and a color cannot change what
        # the tree evaluates to, so the verdict still holds and must not read
        # "stale". One that was already behind stays behind: the tree changed
        # since, and nobody has evaluated it. A material is left out because the
        # evaluated mass comes from it.
        part.last_eval_tree_version = part.tree_version
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise ConflictError(
            f"A part named {request.name!r} already exists.",
            code="part_name_taken",
        ) from None
    _logger.info("part_updated", part_id=str(part.id), tree_version=part.tree_version)
    return PartResponse.model_validate(part)


@router.put("/{part_id}/last-evaluation")
async def record_last_evaluation(
    part_id: uuid.UUID,
    request: PartEvaluationRecord,
    owner_id: Principal,
    session: SessionDep,
) -> PartResponse:
    """Record the outcome of an evaluate on the part row (§4.4a bookkeeping).

    INTERNAL, like every documents route, and deliberately without a public
    gateway twin (the same posture as ``GET /{part_id}/evaluation-request``):
    the gateway calls this itself after geometry has answered, so the stored
    verdict is derived from what geometry actually said and is never a claim a
    browser could POST about its own health.

    Three guards make the record honest rather than merely present:

    - **Monotonic in ``tree_version``.** A late write for an older version is a
      clean no-op (200, record unchanged), so two concurrent evaluates cannot
      resurrect a superseded verdict.
    - **``last_eval_at`` is documents' clock**, never the caller's — one clock
      orders every record.
    - **``updated_at`` does NOT move**, and neither does ``tree_version``: this
      is bookkeeping, not a document edit. Opening a part triggers an evaluate,
      and a register that showed "last worked: just now" because someone LOOKED
      at a part would be lying about the thing it exists to report. The column's
      ``onupdate`` default is suppressed by naming ``updated_at`` explicitly in
      the UPDATE.

    The SCOPE is stored beside the status, derived HERE (audit J3): the caller
    could not supply it if it wanted to — documents applies the rollback bar
    before the evaluate request leaves, so an ``ok`` may be a verdict on a
    two-feature prefix of a nine-feature part, and only documents can say so.
    """
    part = await get_owned_part(session, owner_id, part_id, for_update=True)
    if (
        part.last_eval_tree_version is not None
        and request.tree_version < part.last_eval_tree_version
    ):
        _logger.info(
            "part_eval_record_superseded",
            part_id=str(part.id),
            provided=request.tree_version,
            recorded=part.last_eval_tree_version,
        )
        return PartResponse.model_validate(part)

    scope = await evaluated_scope(session, part)
    await session.execute(
        update(Part)
        .where(Part.id == part.id)
        .values(
            last_eval_status=request.status,
            last_eval_at=datetime.now(UTC),
            last_eval_tree_version=request.tree_version,
            last_eval_scope=scope,
            # Pin updated_at to itself: present in the SET clause, so the
            # column's onupdate default never fires (docstring above).
            updated_at=Part.updated_at,
        )
        .execution_options(synchronize_session=False)
    )
    await session.commit()
    await session.refresh(part)
    _logger.info(
        "part_eval_recorded",
        part_id=str(part.id),
        status=request.status,
        eval_tree_version=request.tree_version,
        tree_version=part.tree_version,
        eval_state=part.eval_state,
        eval_scope=scope,
    )
    return PartResponse.model_validate(part)


@router.delete("/{part_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_part(
    part_id: uuid.UUID, owner_id: Principal, session: SessionDep
) -> None:
    """Delete an owned part (204; uniform 404 for unknown/foreign ids).

    Deletion removes the part's own feature tree unconditionally: the
    parts→features CASCADE removes the tree, and the deferred target-side FK on
    feature_dependencies makes that legal at commit time (docs/design/feature-
    tree.md §2.3 — the intra-part 409-with-dependents pre-check applies to
    deleting a single FEATURE, never the whole part).

    But a part still INSTANCED by an assembly is a cross-document dependent
    (docs/design/assemblies.md §1.2): deleting it is a friendly 409-with-
    dependents listing the referencing assemblies, mirroring the feature 409,
    so an assembly is never left with a dangling instance reference.

    A design's own part is refused (409 ``part_in_design``): it is deleted with
    its component, in the design, where undo can bring it back.
    """
    part = await get_owned_part(session, owner_id, part_id, for_update=True)
    await reject_if_in_design(session, part)
    await reject_if_instanced(session, part_id, owner_id, code="part_has_dependents")
    await session.delete(part)
    await session.commit()
    _logger.info("part_deleted", part_id=str(part_id), owner_id=str(owner_id))
