"""Components held on a face of another one (ONE-FILE slice 3).

A held component is not a body of the solve. It is rigid with its host, so it
rides with the host's solver body like a part inside a rigid sub-assembly, and a
joint to it is a joint to that body. That keeps the solve as small as the assembly
without its held parts: 69 held plates add no unknown.
"""

import uuid
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field
from typing import Protocol

import numpy as np
from loft_wire.assemblies import EvaluateAssemblyRequest, EvaluatedInstance, Placement
from loft_wire.component_hold import ComponentHold, HoldReason, HoldStatus
from loft_wire.part_copies import PartFamily, renamed
from loft_wire.signatures import PlanarFaceSignature

from geometry.assembly.in_context import part_id_of
from geometry.assembly.transform import Pose, as_vector, normalize
from geometry.kernel.face_hold import HoldPlanes
from geometry.kernel.types import BodyShape

#: A place that would move less than this (mm) stays as stored: far below any
#: tolerance, far above round-off, so an evaluation changes nothing by itself.
_MOVED_MM = 1e-9

_MESSAGES: dict[HoldReason, str] = {
    "host_missing": "The component it was placed on is no longer here.",
    "host_replaced": "The component it was placed on now shows a different part.",
    "host_failed": "The part it was placed on has no body.",
    "face_gone": "The face it was placed on no longer exists.",
    "face_tilted": "The face it was placed on now points another way.",
    "face_split": "The face it was placed on is now in pieces at different heights.",
    "cycle": "It is placed on a component that is itself placed on this one.",
}


class HostOccurrence(Protocol):
    """What a hold needs of an occurrence (``evaluate.Occurrence`` is one)."""

    @property
    def occurrence_id(self) -> uuid.UUID: ...
    @property
    def group_id(self) -> uuid.UUID: ...
    @property
    def offset(self) -> Pose | None: ...
    @property
    def part_key(self) -> str: ...
    @property
    def body(self) -> BodyShape | None: ...


@dataclass
class _Held:
    hold: ComponentHold
    place: Placement
    changed: bool = False
    reason: HoldReason | None = None


@dataclass
class Holds:
    """How the held components of one assembly ride with the others."""

    held: dict[uuid.UUID, _Held] = field(default_factory=dict[uuid.UUID, _Held])
    #: A held component -> the solver body it rides with, and its pose in that
    #: body's frame. One that has no host any more is not here: it stands alone.
    carried: dict[uuid.UUID, tuple[uuid.UUID, Pose]] = field(
        default_factory=dict[uuid.UUID, tuple[uuid.UUID, Pose]]
    )

    def root_of(self, instance_id: uuid.UUID) -> uuid.UUID:
        """The solver body the component *instance_id* moves with."""
        carried = self.carried.get(instance_id)
        return instance_id if carried is None else carried[0]

    def offset_of(self, instance_id: uuid.UUID, offset: Pose | None) -> Pose | None:
        """*offset* in component *instance_id*, in the frame of its solver body."""
        carried = self.carried.get(instance_id)
        if carried is None:
            return offset
        return carried[1] if offset is None else carried[1].compose(offset)

    def place(
        self, request: EvaluateAssemblyRequest, solved: dict[uuid.UUID, Placement]
    ) -> None:
        """Add every held component's pose to *solved*."""
        seeds = {inst.instance_id: inst.placement for inst in request.instances}
        for instance_id, (root, offset) in self.carried.items():
            frame = Pose.from_placement(solved.get(root, seeds[root]))
            solved[instance_id] = frame.compose(offset).to_placement()

    def statuses(
        self, request: EvaluateAssemblyRequest, solved: dict[uuid.UUID, Placement]
    ) -> list[HoldStatus]:
        seeds = {inst.instance_id: inst.placement for inst in request.instances}
        return [
            HoldStatus(
                instance_id=instance_id,
                host_instance_id=one.hold.face.instance_id,
                state="ok" if one.reason is None else "error",
                reason=one.reason,
                message=None if one.reason is None else _MESSAGES[one.reason],
                place=one.place,
                placement=solved.get(instance_id, seeds[instance_id]),
                changed=one.changed,
            )
            for instance_id, one in self.held.items()
        ]


def _followed(hold: ComponentHold, height: float) -> Placement | None:
    """The place on the face at *height*, or None where that is the stored one."""
    normal = normalize(as_vector(hold.face.signature.normal))
    pose = Pose.from_placement(hold.place)
    by = height + hold.gap_mm - float(np.dot(pose.t, normal))
    if abs(by) <= _MOVED_MM:
        return None
    return Pose(t=pose.t + by * normal, q=pose.q).to_placement()


def find_holds[O: HostOccurrence](
    request: EvaluateAssemblyRequest,
    occurrences: Sequence[O],
    face_names: Callable[[str], Sequence[str | None] | None],
) -> Holds:
    """Find the face of every held component of *request* and chain it to the
    solver body it rides with. A lost face keeps the last good place."""
    out = Holds()
    wanted = [inst for inst in request.instances if inst.hold is not None]
    if not wanted:
        return out
    by_id = {occ.occurrence_id: occ for occ in occurrences}
    planes: dict[str, HoldPlanes] = {}
    for inst in wanted:
        hold = inst.hold
        assert hold is not None
        one = out.held[inst.instance_id] = _Held(hold, hold.place)
        host = by_id.get(hold.face.instance_id)
        if host is None:
            one.reason = "host_missing"
        elif part_id_of(host.part_key) != hold.host_part_id:
            one.reason = "host_replaced"
        elif host.body is None:
            one.reason = "host_failed"
        else:
            if host.part_key not in planes:
                names = face_names(host.part_key)
                planes[host.part_key] = HoldPlanes(host.body, names)
            height = planes[host.part_key].height(hold.face.signature)
            if isinstance(height, str):
                one.reason = height
            else:
                followed = _followed(hold, height)
                if followed is not None:
                    one.place, one.changed = followed, True
    _chain(out, by_id, wanted)
    return out


def _chain[O: HostOccurrence](
    out: Holds, by_id: dict[uuid.UUID, O], wanted: Iterable[EvaluatedInstance]
) -> None:
    """Fill ``carried``: each held component's pose in the frame of the first
    component down its chain of hosts that is held on nothing. A loop has no such
    component, so each one in it stands where it is."""
    loops: set[uuid.UUID] = set()
    for inst in wanted:
        trail: list[tuple[uuid.UUID, O]] = []
        current = inst.instance_id
        while current in out.held and current not in out.carried:
            passed = [instance_id for instance_id, _ in trail]
            if current in passed:
                looped = passed[passed.index(current) :]
                loops.update(looped)
                for instance_id in looped:
                    out.held[instance_id].reason = "cycle"
                trail = trail[: passed.index(current)]
            host = by_id.get(out.held[current].hold.face.instance_id)
            if current in loops or host is None:
                break
            trail.append((current, host))
            current = host.group_id
        for instance_id, host in reversed(trail):
            pose = Pose.from_placement(out.held[instance_id].place)
            if host.offset is not None:
                pose = host.offset.compose(pose)
            root = host.group_id
            if root in out.carried:
                root, first = out.carried[root]
                pose = first.compose(pose)
            out.carried[instance_id] = (root, pose)


def holds_onto_shown(
    instances: list[EvaluatedInstance],
    occurrences: Iterable[HostOccurrence],
    family: PartFamily,
) -> list[EvaluatedInstance]:
    """*instances*, each hold naming its face by the part the host shows now, where
    that is a copy of the part it was picked on (:mod:`loft_wire.part_copies`)."""
    shown = {occ.occurrence_id: part_id_of(occ.part_key) for occ in occurrences}

    def onto(inst: EvaluatedInstance) -> EvaluatedInstance:
        hold = inst.hold
        now = None if hold is None else shown.get(hold.face.instance_id)
        if hold is None or now is None or now == hold.host_part_id:
            return inst
        if not family.related(now, hold.host_part_id):
            return inst
        signature = renamed(
            hold.face.signature.model_dump(mode="json"), family.ids_of(now)
        )
        face = hold.face.model_copy(
            update={"signature": PlanarFaceSignature.model_validate(signature)}
        )
        moved = hold.model_copy(update={"face": face, "host_part_id": now})
        return inst.model_copy(update={"hold": moved})

    return [onto(inst) for inst in instances]
