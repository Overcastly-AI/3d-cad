"""Insert > Fastener (FASTENER-LIBRARY, RESEARCH §36).

``GET /api/v1/fasteners`` serves the table, ``POST /api/v1/fasteners/preview``
expands one fastener without storing anything, and
``POST /api/v1/assemblies/{id}/fasteners`` puts one in each picked hole: it
finds the owner's part of that size or makes it, and adds an instance and a
rigid joint per hole, all in one transaction and one undo step. A part is made
once per size, so the parts list counts every screw of a size on one line. A
stack (FASTENER-STACKS, RESEARCH §38) does the same for its washers and nut,
marks their joints as one stack, and may be repeated at every hole like the
picked one by a hole-driven pattern of all its members.

New parts are filed in a "Fasteners" folder of the parts drawer, as Toolbox
keeps its parts out of the way of yours. Undoing an insert leaves the part
there for the next one, and it can be deleted like any other.
"""

import uuid
from collections.abc import Sequence

from fastapi import APIRouter, status
from loft_wire.assemblies import (
    IDENTITY_PLACEMENT,
    MAX_ASSEMBLY_INSTANCES,
    MAX_ASSEMBLY_MATES,
    EvaluatedInstance,
)
from loft_wire.component_patterns import HoleComponentPattern, HoleRef
from loft_wire.fastener_insert import (
    FastenerHole,
    FastenerInsert,
    FastenerInsertResponse,
    FastenerPreview,
)
from loft_wire.fastener_member import FastenerMember, FastenerRole
from loft_wire.fastener_stack import FAR_ROLES, StackMember, stack_members
from loft_wire.fasteners import (
    FASTENER_PLUGIN_ID,
    FASTENER_PLUGIN_VERSION,
    FastenerCatalog,
    FastenerSpec,
    designation,
    fastener_catalog,
    fastener_info,
    fastener_inputs,
    seat_origin,
)
from loft_wire.features import CustomFeature, EvaluatedFeatureInput
from loft_wire.joints import JointMate
from loft_wire.materials import MaterialAssignment
from loft_wire.signatures import EdgeSignature
from py_kit import ConflictError, ValidationApiError, get_logger
from py_kit.db import SessionDep
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from documents import db
from documents.assemblies import (
    ensure_fresh,
    ensure_mate_members,
    graph_response,
    serialize_owner_writes,
)
from documents.assembly_history import (
    ASSEMBLY_HISTORY,
    ordered_instances,
    ordered_mates,
)
from documents.component_names import copy_instance_name
from documents.custom_features import prepare_custom_write
from documents.expansion import off_loop
from documents.fastener_rows import fastener_features, fasteners_of
from documents.occurrences import reject_oversize
from documents.parts import Principal, get_owned_assembly
from documents.pattern_rows import require_pattern_room, validate_pattern
from documents.step_import import unique_name

_logger = get_logger("documents.fasteners")

router = APIRouter(prefix="/api/v1", tags=["fasteners"])

#: The parts-drawer folder new library parts are filed in.
FASTENER_FOLDER = "Fasteners"
#: What a library fastener is made of (its part's default, which the user may
#: change like any part's).
FASTENER_MATERIALS = MaterialAssignment(default_material="steel_fastener")
#: The feature and instance ids of a preview, which is never stored.
_PREVIEW_ID = uuid.UUID("00000000-0000-4000-8000-00000000fa57")


@router.get("/fasteners")
async def get_fasteners(owner_id: Principal) -> FastenerCatalog:
    """The library: types, sizes, lengths, and the holes made for each size."""
    del owner_id
    return fastener_catalog()


def _feature(
    part: db.Part, feature_id: uuid.UUID, fastener: FastenerSpec
) -> CustomFeature:
    """The one feature of *fastener*'s part, expanded as any write is."""
    envelope = CustomFeature.model_validate(
        {
            "type": "custom",
            "version": 1,
            "params": {
                "plugin_id": FASTENER_PLUGIN_ID,
                "plugin_version": FASTENER_PLUGIN_VERSION,
                "inputs": fastener_inputs(fastener),
            },
        }
    )
    return prepare_custom_write(part, envelope, feature_id, 0, [])


def _new_part(owner_id: uuid.UUID, name: str, folder_id: uuid.UUID | None) -> db.Part:
    return db.Part(
        id=uuid.uuid4(),
        owner_id=owner_id,
        name=name,
        folder_id=folder_id,
        materials=FASTENER_MATERIALS.model_dump(mode="json"),
        parameters=[],
        tree_version=1,
    )


@router.post("/fasteners/preview")
async def preview_fastener(
    request: FastenerSpec, owner_id: Principal
) -> FastenerPreview:
    """The fastener as an evaluation carries it, before it is stored."""
    name = designation(request)
    part = _new_part(owner_id, name, None)
    feature = await off_loop(_feature, part, _PREVIEW_ID, request)
    slug = name.lower().replace(" ", "-")
    return FastenerPreview(
        designation=name,
        instance=EvaluatedInstance(
            instance_id=_PREVIEW_ID,
            part_key=f"fastener-{slug}@{FASTENER_PLUGIN_VERSION}",
            name=name,
            features=[
                EvaluatedFeatureInput(id=member.id, feature=member.feature)
                for member in feature.params.expansion or []
            ],
            materials=FASTENER_MATERIALS,
            fastener=fastener_info(request),
        ),
        seat=seat_origin(request, _PREVIEW_ID),
    )


async def _existing_part(
    session: AsyncSession, owner_id: uuid.UUID, fastener: FastenerSpec
) -> db.Part | None:
    """The owner's oldest part that is exactly this fastener, and will stay so:
    one whose size follows a formula is this size only for now."""
    rows = (
        await session.scalars(
            fastener_features()
            .join(db.Part, db.Part.id == db.Feature.part_id)
            # Never one that belongs to a design: it goes when that design does.
            .where(db.Part.owner_id == owner_id, db.Part.design_id.is_(None))
        )
    ).all()
    same = [
        part_id
        for part_id, info in (
            await fasteners_of(
                session, {row.part_id for row in rows if not row.expressions}
            )
        ).items()
        if info.spec == fastener
    ]
    if not same:
        return None
    return await session.scalar(
        select(db.Part)
        .where(db.Part.id.in_(same))
        .order_by(db.Part.created_at, db.Part.id)
        .limit(1)
    )


async def _folder(session: AsyncSession, owner_id: uuid.UUID) -> db.Folder:
    folder = await session.scalar(
        select(db.Folder).where(
            db.Folder.owner_id == owner_id,
            db.Folder.kind == "part",
            db.Folder.parent_id.is_(None),
            db.Folder.name == FASTENER_FOLDER,
        )
    )
    if folder is None:
        folder = db.Folder(
            id=uuid.uuid4(), owner_id=owner_id, kind="part", name=FASTENER_FOLDER
        )
        session.add(folder)
        await session.flush()
    return folder


async def _make_part(
    session: AsyncSession, owner_id: uuid.UUID, fastener: FastenerSpec
) -> db.Part:
    folder = await _folder(session, owner_id)
    taken = await session.scalars(
        select(db.Part.name).where(
            db.Part.owner_id == owner_id, db.Part.folder_id == folder.id
        )
    )
    name = designation(fastener)
    part = _new_part(owner_id, unique_name(name, set(taken)), folder.id)
    feature_id = uuid.uuid4()
    envelope = await off_loop(_feature, part, feature_id, fastener)
    session.add(part)
    await session.flush()  # the part row must exist before its feature
    session.add(
        db.Feature(
            id=feature_id,
            part_id=part.id,
            order_index=0,
            name=name,
            type=envelope.type,
            param_version=envelope.version,
            params=envelope.params.model_dump(mode="json"),
        )
    )
    return part


async def library_part(
    session: AsyncSession, owner_id: uuid.UUID, fastener: FastenerSpec
) -> tuple[db.Part, bool]:
    """The owner's part that is *fastener*, and whether it was made just now.
    Call it under :func:`serialize_owner_writes`: it is read-then-write."""
    found = await _existing_part(session, owner_id, fastener)
    if found is not None:
        return found, False
    return await _make_part(session, owner_id, fastener), True


def reject_over_limit(
    instances: Sequence[db.Instance], mates: Sequence[db.Mate], adding: int
) -> None:
    """The per-request work bounds an instance or mate insert keeps."""
    if len(instances) + adding > MAX_ASSEMBLY_INSTANCES:
        raise ValidationApiError(
            f"An assembly holds at most {MAX_ASSEMBLY_INSTANCES} instances; this "
            f"insert would make {len(instances) + adding}.",
            code="instance_limit_exceeded",
            details={"max_instances": MAX_ASSEMBLY_INSTANCES},
        )
    if len(mates) + adding > MAX_ASSEMBLY_MATES:
        raise ValidationApiError(
            f"An assembly holds at most {MAX_ASSEMBLY_MATES} mates; this insert "
            f"would make {len(mates) + adding}.",
            code="mate_limit_exceeded",
            details={"max_mates": MAX_ASSEMBLY_MATES},
        )


async def _repeat_on_holes(
    session: AsyncSession,
    owner_id: uuid.UUID,
    assembly_id: uuid.UUID,
    request: FastenerInsert,
    added: Sequence[tuple[FastenerHole, uuid.UUID, StackMember, db.Instance]],
) -> None:
    """One hole-driven pattern per ``every_hole`` hole, all its members the
    seeds, so they are repeated, counted and deleted as one."""
    repeated = [hole for hole in request.holes if hole.every_hole]
    if not repeated:
        return
    if len(request.driven_counts) != len(repeated):
        raise ValidationApiError(
            "The holes to repeat this fastener on could not be counted.",
            code="pattern_unresolved",
        )
    await session.flush()
    for hole, count in zip(repeated, request.driven_counts, strict=True):
        if count < 2:
            continue  # no other hole like it: the one just filled is the set
        assert isinstance(hole.origin.signature, EdgeSignature)
        pattern = HoleComponentPattern(
            seed_instance_ids=[row.id for at, _, _, row in added if at is hole],
            seed_hole=HoleRef(
                instance_id=hole.origin.instance_id, signature=hole.origin.signature
            ),
        )
        await validate_pattern(session, owner_id, assembly_id, pattern)
        session.add(
            db.AssemblyPattern(
                id=uuid.uuid4(),
                assembly_id=assembly_id,
                order_index=await require_pattern_room(session, assembly_id),
                type=pattern.type,
                params=pattern.model_dump(mode="json"),
                driven_count=count,
            )
        )
        await session.flush()


@router.post("/assemblies/{assembly_id}/fasteners", status_code=status.HTTP_201_CREATED)
async def insert_fasteners(
    assembly_id: uuid.UUID,
    request: FastenerInsert,
    owner_id: Principal,
    session: SessionDep,
) -> FastenerInsertResponse:
    """Put a fastener, or a stack of them, in each hole, seated on its faces."""
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    ensure_fresh(assembly, request.expected_version)
    # Find-or-create is read-then-write: one insert per owner at a time, so two
    # at once cannot each make the same part.
    await serialize_owner_writes(session, owner_id)
    pre_op = await ASSEMBLY_HISTORY.baseline_state(session, assembly)
    instances = list(await ordered_instances(session, assembly_id))
    mates = await ordered_mates(session, assembly_id)
    # The same members in every hole; only a countersunk head's depth differs.
    by_hole = [
        list(stack_members(request.fastener, request.stack, hole.origin))
        for hole in request.holes
    ]
    members = by_hole[0]
    reject_over_limit(instances, mates, len(request.holes) * len(members))

    try:
        parts: dict[FastenerRole, db.Part] = {}
        created = False
        for member in members:
            part, made = await library_part(session, owner_id, member.fastener)
            created = created or (made and member.role == "screw")
            parts[member.role] = part

        names = {row.name for row in instances}
        added: list[tuple[FastenerHole, uuid.UUID, StackMember, db.Instance]] = []
        for hole, in_hole in zip(request.holes, by_hole, strict=True):
            stack_id = uuid.uuid4()
            for member in in_hole:
                name = copy_instance_name(parts[member.role].name, names)
                names.add(name)
                placed = (
                    hole.placement
                    if member.role == "screw"
                    else hole.stack_placements.get(member.role)
                )
                instance = db.Instance(
                    id=uuid.uuid4(),
                    assembly_id=assembly_id,
                    ref_document_id=parts[member.role].id,
                    ref_document_kind="part",
                    ref_pinned_version=None,
                    name=name,
                    grounded=False,
                    placement=(placed or IDENTITY_PLACEMENT).model_dump(mode="json"),
                    order_index=len(instances) + len(added),
                )
                added.append((hole, stack_id, member, instance))
        session.add_all([instance for *_, instance in added])
        await session.flush()
    except IntegrityError as exc:
        await session.rollback()
        raise ConflictError(
            "The fastener library changed while this was being inserted. Try again.",
            code="fastener_library_changed",
        ) from exc

    checked: set[uuid.UUID] = set()
    for index, (hole, stack_id, member, instance) in enumerate(added):
        origin = hole.far if member.role in FAR_ROLES else hole.origin
        assert origin is not None  # a nut without a far side is refused at parse
        joint = JointMate(
            motion="rigid",
            a=origin,
            b=seat_origin(member.fastener, instance.id),
            offset_mm=member.offset_mm,
            fastener=(
                None
                if request.stack is None
                else FastenerMember(stack_id=stack_id, role=member.role)
            ),
        )
        if origin.instance_id not in checked:
            await ensure_mate_members(session, owner_id, assembly_id, joint)
            checked.add(origin.instance_id)
        session.add(
            db.Mate(
                id=uuid.uuid4(),
                assembly_id=assembly_id,
                order_index=len(mates) + index,
                type=joint.type,
                params=joint.model_dump(mode="json"),
            )
        )
    await _repeat_on_holes(session, owner_id, assembly_id, request, added)
    await reject_oversize(session, owner_id, assembly_id)
    assembly.doc_version += 1
    await ASSEMBLY_HISTORY.record(session, assembly, pre_op)
    await session.commit()
    _logger.info(
        "fasteners_inserted",
        assembly_id=str(assembly_id),
        part_id=str(parts["screw"].id),
        part_created=created,
        count=len(added),
        doc_version=assembly.doc_version,
    )
    return FastenerInsertResponse(
        part_id=parts["screw"].id,
        part_created=created,
        instance_ids=[instance.id for *_, instance in added],
        graph=await graph_response(session, assembly),
    )
