"""Change placed fasteners in place (FASTENER-RESIZE, RESEARCH §38).

``PATCH /api/v1/assemblies/{id}/fasteners`` points each instance at the library
part it becomes. The instance row, and so everything that names it, stays: its
mates, the patterns and mirrors it seeds, its place in the parts list. Three
things follow the new part:

- a reference to its seat circle, which is another circle in another size;
- the names of any other faces and edges picked on it, which start with the
  id of the feature that made them (:func:`_onto_new_part`);
- how far each member of the stack stands off its plate.

Washers and nuts the edit adds or drops enter and leave the patterns and
mirrors of their screw. It is one write and one undo step. The preview runs the
same code and rolls it back, so what is previewed is what is written.
"""

import copy
import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any, cast

from fastapi import APIRouter
from loft_wire.assemblies import IDENTITY_PLACEMENT
from loft_wire.component_mirrors import MAX_MIRROR_SEEDS
from loft_wire.component_patterns import MAX_PATTERN_SEEDS
from loft_wire.fastener_edit import (
    FastenerEdit,
    FastenerEditPreview,
    FastenerEditResponse,
    FastenerEditTarget,
)
from loft_wire.fastener_member import FastenerMember, FastenerRole
from loft_wire.fastener_stack import (
    FAR_ROLES,
    FastenerStack,
    StackMember,
    stack_members,
)
from loft_wire.fasteners import FastenerInfo, FastenerSpec, seat_diameter, seat_origin
from loft_wire.joints import MAX_JOINT_LENGTH_MM, JointMate, JointOrigin
from loft_wire.signatures import EdgeSignature
from py_kit import NotFoundError, ValidationApiError, get_logger
from py_kit.db import SessionDep
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from documents import db
from documents.assemblies import (
    MATE_ADAPTER,
    build_evaluate_assembly_request,
    ensure_fresh,
    ensure_mate_members,
    graph_response,
    serialize_owner_writes,
)
from documents.assembly_history import (
    ASSEMBLY_HISTORY,
    ordered_instances,
    ordered_mates,
    ordered_mirrors,
    ordered_patterns,
)
from documents.component_names import copy_instance_name
from documents.earlier import stored_members
from documents.fastener_rows import fastener_features, fasteners_of
from documents.fasteners import library_part, reject_over_limit
from documents.id_remap import remap_ids
from documents.instance_removal import remove_instances
from documents.occurrences import reject_oversize
from documents.parts import Principal, get_owned_assembly

_logger = get_logger("documents.fastener_edit")

router = APIRouter(prefix="/api/v1", tags=["fasteners"])

#: A stored circle this close to the seat circle is the seat circle (mm).
_SEAT_TOL_MM = 1e-6


@dataclass
class _Placed:
    """One member of a stack as it stands: its instance and its seat joint."""

    instance: db.Instance
    fastener: FastenerInfo
    mate: db.Mate | None
    joint: JointMate | None


def _is_seat(signature: object, spec: FastenerSpec) -> bool:
    """Whether a stored signature is *spec*'s seat circle."""
    try:
        edge = EdgeSignature.model_validate(signature)
    except ValidationError:
        return False
    radius = seat_diameter(spec.kind, spec.size) / 2.0
    return edge.curve == "circle" and all(
        abs(point.x - x) + abs(point.y) + abs(point.z) < _SEAT_TOL_MM
        for point, x in ((edge.end_a, radius), (edge.midpoint, -radius))
    )


def _onto_new_part(
    value: Any,
    instance_id: uuid.UUID,
    old: FastenerSpec,
    new: FastenerSpec,
    ids: Mapping[str, str],
) -> Any:
    """*value* (a mate's, pattern's or mirror's params) with what it picks on
    *instance_id* moved from the *old* fastener to the *new* one. *ids* maps
    the features of the old part to those of the new."""
    if isinstance(value, list):
        items = cast(list[Any], value)
        return [_onto_new_part(item, instance_id, old, new, ids) for item in items]
    if not isinstance(value, dict):
        return value
    entry = cast(dict[str, Any], value)
    if entry.get("instance_id") != str(instance_id):
        return {
            key: _onto_new_part(item, instance_id, old, new, ids)
            for key, item in entry.items()
        }
    if _is_seat(entry.get("signature"), old):
        was = seat_origin(old, instance_id)
        seat = seat_origin(new, instance_id)
        moved = {**entry, "signature": seat.signature.model_dump(mode="json")}
        if was.flip != seat.flip and "flip" in entry:
            # Another type's seat circle may face the other way up.
            moved["flip"] = not entry["flip"]
        return moved
    # Another part, not a copy: a digest in a name would be of the old one's ids.
    return remap_ids(entry, ids, keep_digests=False)


async def _member_ids(
    session: AsyncSession, old: uuid.UUID, new: uuid.UUID
) -> dict[str, str]:
    """The features that generate part *old* -> those of part *new*, by what
    each one is. For two sizes of one type, whose features correspond."""
    by_part: dict[uuid.UUID, dict[tuple[str, int], str]] = {old: {}, new: {}}
    rows = await session.scalars(
        fastener_features().where(db.Feature.part_id.in_([old, new]))
    )
    for row in rows:
        for member in stored_members(row.params):
            key = (str(member["role"]), int(member["index"]))
            by_part[row.part_id][key] = str(member["id"])
    return {
        member_id: by_part[new][key]
        for key, member_id in by_part[old].items()
        if key in by_part[new]
    }


class _Editor:
    """One edit of one assembly, up to the flush."""

    def __init__(
        self, session: AsyncSession, owner_id: uuid.UUID, assembly: db.Assembly
    ) -> None:
        self.session = session
        self.owner_id = owner_id
        self.assembly = assembly
        self.changed: list[uuid.UUID] = []

    async def run(self, request: FastenerEdit) -> None:
        for target in request.targets:
            await self._edit(target, request)
        await reject_oversize(self.session, self.owner_id, self.assembly.id)

    async def _stack_of(
        self, instance_id: uuid.UUID
    ) -> tuple[dict[FastenerRole, _Placed], uuid.UUID | None]:
        """The members placed with *instance_id*, and their stack's id."""
        instances = {
            row.id: row
            for row in await ordered_instances(self.session, self.assembly.id)
        }
        named = instances.get(instance_id)
        if named is None:
            raise NotFoundError("Instance not found.", code="instance_not_found")
        infos = await fasteners_of(
            self.session,
            {
                row.ref_document_id
                for row in instances.values()
                if row.ref_document_kind == "part"
            },
        )
        lead = infos.get(named.ref_document_id)
        if lead is None:
            raise ValidationApiError(
                f"{named.name} is not a fastener of the library.",
                code="fastener_edit_not_a_fastener",
                details={"instance_id": str(instance_id)},
            )
        joints = [
            (row, joint)
            for row in await ordered_mates(self.session, self.assembly.id)
            if isinstance(joint := MATE_ADAPTER.validate_python(row.params), JointMate)
        ]
        own = next(
            (
                (row, joint)
                for row, joint in joints
                if joint.motion == "rigid"
                and joint.b.instance_id == instance_id
                and _is_seat(joint.b.signature.model_dump(), lead.spec)
            ),
            None,
        )
        if own is None:
            return {"screw": _Placed(named, lead, None, None)}, None
        tag = own[1].fastener
        placed: dict[FastenerRole, _Placed] = {
            "screw": _Placed(named, lead, own[0], own[1])
        }
        if tag is None:
            return placed, None
        if tag.role != "screw":
            raise ValidationApiError(
                f"{named.name} is part of a bolted stack: edit its screw.",
                code="fastener_edit_not_the_screw",
                details={"instance_id": str(instance_id)},
            )
        for row, joint in joints:
            member = joint.fastener
            if member is None or member.stack_id != tag.stack_id:
                continue
            instance = instances.get(joint.b.instance_id)
            info = None if instance is None else infos.get(instance.ref_document_id)
            if instance is not None and info is not None:
                placed.setdefault(member.role, _Placed(instance, info, row, joint))
        return placed, tag.stack_id

    async def _edit(self, target: FastenerEditTarget, request: FastenerEdit) -> None:
        placed, stack_id = await self._stack_of(target.instance_id)
        screw = placed["screw"]
        seated = screw.joint.a if screw.joint else None
        near = target.origin or seated
        members = list(stack_members(request.fastener, request.stack, near))
        before = {
            member.role: member.offset_mm
            for member in stack_members(
                screw.fastener.spec,
                FastenerStack(
                    head_washer="head_washer" in placed,
                    nut="nut" in placed,
                    nut_washer={"nut", "nut_washer"} <= placed.keys(),
                ),
                seated,
            )
        }
        wanted = {member.role for member in members}
        unwanted = [row.instance for role, row in placed.items() if role not in wanted]
        if unwanted:
            await remove_instances(
                self.session,
                self.owner_id,
                unwanted[0].assembly_id,
                [instance.id for instance in unwanted],
            )

        adding = [member for member in members if member.role not in placed]
        if screw.joint is None and (adding or target.origin is not None):
            raise ValidationApiError(
                f"{screw.instance.name} is held by mates of its own, not seated in "
                "a hole, so a washer or nut has nowhere to go. Insert it again on "
                "the hole to give it one.",
                code="fastener_edit_not_seated",
                details={"instance_id": str(target.instance_id)},
            )
        beyond = next(
            (
                row.joint.a
                for role, row in placed.items()
                if role in FAR_ROLES and row.joint is not None
            ),
            None,
        )
        far = target.far or beyond
        stack_id = (stack_id or uuid.uuid4()) if len(members) > 1 else None
        new_ids: list[uuid.UUID] = []
        for member in members:
            origin = far if member.role in FAR_ROLES else near
            if origin is None and member.role in FAR_ROLES:
                raise ValidationApiError(
                    f"The hole {screw.instance.name} is in does not come out, so "
                    "it has no place for a nut.",
                    code="fastener_edit_no_far_side",
                    details={"instance_id": str(target.instance_id)},
                )
            tag = (
                None
                if stack_id is None
                else FastenerMember(stack_id=stack_id, role=member.role)
            )
            existing = placed.get(member.role)
            if existing is None:
                assert origin is not None
                new_ids.append(await self._add(member, origin, tag, screw.instance))
            else:
                await self._change(
                    existing, member, origin, tag, before.get(member.role, 0.0)
                )
                self.changed.append(existing.instance.id)
        await self._join_groups(screw.instance.id, new_ids)
        self.changed.extend(new_ids)

    async def _names(self) -> set[str]:
        rows = await ordered_instances(self.session, self.assembly.id)
        return {row.name for row in rows}

    async def _change(
        self,
        row: _Placed,
        member: StackMember,
        origin: JointOrigin | None,
        tag: FastenerMember | None,
        was: float,
    ) -> None:
        """Point *row* at the part *member* is and bring its references along.
        *was* is the stand-off its stack gave it before."""
        instance, old, new = row.instance, row.fastener.spec, member.fastener
        if old != new:
            before = await self.session.get(db.Part, instance.ref_document_id)
            part, _ = await library_part(self.session, self.owner_id, new)
            ids = (
                await _member_ids(self.session, instance.ref_document_id, part.id)
                if old.kind == new.kind
                else {}
            )
            for owner in (
                *await ordered_mates(self.session, self.assembly.id),
                *await ordered_patterns(self.session, self.assembly.id),
                *await ordered_mirrors(self.session, self.assembly.id),
            ):
                moved = _onto_new_part(owner.params, instance.id, old, new, ids)
                if moved != owner.params:
                    owner.params = moved
            instance.ref_document_id = part.id
            # A name the library gave follows the size; the user's own stays.
            given = {row.fastener.designation, before.name if before else ""}
            if instance.name.rpartition(" <")[0] in given:
                instance.name = copy_instance_name(
                    part.name, await self._names() - {instance.name}
                )
            await self.session.flush()
        if row.mate is None or row.joint is None:
            return
        joint = JointMate.model_validate(row.mate.params)
        # Any stand-off the user added to the washer's own stays on top of it.
        offset = joint.offset_mm - was + member.offset_mm
        if abs(offset) > MAX_JOINT_LENGTH_MM:
            raise ValidationApiError(
                f"{instance.name} would stand more than {MAX_JOINT_LENGTH_MM:g} mm "
                "off its plate.",
                code="fastener_edit_offset_too_large",
                details={"instance_id": str(instance.id)},
            )
        joint = joint.model_copy(
            update={
                "a": joint.a if origin is None else origin,
                "offset_mm": offset,
                "fastener": tag,
            }
        )
        params = joint.model_dump(mode="json")
        if params != row.mate.params:
            if origin is not None and origin != row.joint.a:
                await ensure_mate_members(
                    self.session, self.owner_id, self.assembly.id, joint
                )
            row.mate.params = params
            await self.session.flush()

    async def _add(
        self,
        member: StackMember,
        origin: JointOrigin,
        tag: FastenerMember | None,
        beside: db.Instance,
    ) -> uuid.UUID:
        """A washer or nut the stack did not have, on a joint of its own."""
        instances = await ordered_instances(self.session, self.assembly.id)
        mates = await ordered_mates(self.session, self.assembly.id)
        reject_over_limit(instances, mates, 1)
        part, _ = await library_part(self.session, self.owner_id, member.fastener)
        instance = db.Instance(
            id=uuid.uuid4(),
            assembly_id=self.assembly.id,
            ref_document_id=part.id,
            ref_document_kind="part",
            ref_pinned_version=None,
            name=copy_instance_name(part.name, {row.name for row in instances}),
            grounded=False,
            # Near where it will be; its joint decides.
            placement=copy.deepcopy(beside.placement)
            or IDENTITY_PLACEMENT.model_dump(mode="json"),
            order_index=len(instances),
        )
        self.session.add(instance)
        await self.session.flush()
        joint = JointMate(
            motion="rigid",
            a=origin,
            b=seat_origin(member.fastener, instance.id),
            offset_mm=member.offset_mm,
            fastener=tag,
        )
        await ensure_mate_members(self.session, self.owner_id, self.assembly.id, joint)
        self.session.add(
            db.Mate(
                id=uuid.uuid4(),
                assembly_id=self.assembly.id,
                order_index=len(mates),
                type=joint.type,
                params=joint.model_dump(mode="json"),
            )
        )
        await self.session.flush()
        return instance.id

    async def _join_groups(self, screw: uuid.UUID, added: list[uuid.UUID]) -> None:
        """Seed every pattern and mirror the screw seeds with what was added."""
        if not added:
            return
        for kind, limit, rows in (
            (
                "pattern",
                MAX_PATTERN_SEEDS,
                await ordered_patterns(self.session, self.assembly.id),
            ),
            (
                "mirror",
                MAX_MIRROR_SEEDS,
                await ordered_mirrors(self.session, self.assembly.id),
            ),
        ):
            for row in rows:
                seeds = cast(list[str], row.params["seed_instance_ids"])
                if str(screw) not in seeds:
                    continue
                joined = [*seeds, *map(str, added)]
                if len(joined) > limit:
                    raise ValidationApiError(
                        f"A {kind} repeats at most {limit} components, and the "
                        f"washers and nuts would take one of this assembly's past "
                        f"that. Split the {kind} in two, or change fewer fasteners.",
                        code="fastener_edit_too_many_seeds",
                        details={f"{kind}_id": str(row.id), "max_seeds": limit},
                    )
                row.params = {**row.params, "seed_instance_ids": joined}
        await self.session.flush()


async def _apply(
    session: AsyncSession,
    owner_id: uuid.UUID,
    assembly: db.Assembly,
    edit: FastenerEdit,
) -> list[uuid.UUID]:
    # Find-or-create of the library parts is read-then-write (as the insert's).
    await serialize_owner_writes(session, owner_id)
    editor = _Editor(session, owner_id, assembly)
    await editor.run(edit)
    return editor.changed


@router.patch("/assemblies/{assembly_id}/fasteners")
async def edit_fasteners(
    assembly_id: uuid.UUID,
    request: FastenerEdit,
    owner_id: Principal,
    session: SessionDep,
) -> FastenerEditResponse:
    """Change the size, length, type, washers or nut of placed fasteners."""
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    ensure_fresh(assembly, request.expected_version)
    pre_op = await ASSEMBLY_HISTORY.baseline_state(session, assembly)
    changed = await _apply(session, owner_id, assembly, request)
    assembly.doc_version += 1
    await ASSEMBLY_HISTORY.record(session, assembly, pre_op)
    await session.commit()
    _logger.info(
        "fasteners_edited",
        assembly_id=str(assembly_id),
        count=len(changed),
        doc_version=assembly.doc_version,
    )
    return FastenerEditResponse(
        instance_ids=changed, graph=await graph_response(session, assembly)
    )


@router.post("/assemblies/{assembly_id}/fasteners/edit-preview")
async def preview_fastener_edit(
    assembly_id: uuid.UUID,
    request: FastenerEdit,
    owner_id: Principal,
    session: SessionDep,
) -> FastenerEditPreview:
    """The assembly as :func:`edit_fasteners` would leave it; nothing is kept."""
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    ensure_fresh(assembly, request.expected_version)
    changed = await _apply(session, owner_id, assembly, request)
    after = await build_evaluate_assembly_request(session, assembly)
    await session.rollback()
    return FastenerEditPreview(request=after, instance_ids=changed)
