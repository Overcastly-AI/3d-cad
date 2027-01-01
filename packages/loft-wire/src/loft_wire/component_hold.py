"""A component held on another component's flat face (ONE-FILE slice 3).

"Start on a face": a component is made on a face of another one and stays on it.
A hold is a record of the component, not a joint: the component keeps its own
place in the host's frame and moves only along the face's normal, so a host made
thicker carries it and a host made wider does not slide it (a joint sits at the
face's CENTER, which both edits move).

Geometry finds the face again in every evaluation of the assembly and reports it
(:class:`HoldStatus`); documents stores the last good place
(:class:`HoldPlaceWrite`), so a component whose face is gone stays where it was.
"""

import math
import uuid
from typing import Any, Literal, Self

from pydantic import BaseModel, Field, model_validator

from loft_wire.assembly_mates import MateFaceRef
from loft_wire.geometry import Vec3
from loft_wire.placement import Placement, Quat
from loft_wire.signatures import PlanarFaceSignature

#: How many holds one evaluation may report: one per component (a work bound).
MAX_HOLDS = 1000


class ComponentHold(BaseModel):
    """Where a component is held: a flat face of another component."""

    face: MateFaceRef = Field(
        description="The face, in its part's frame, and the occurrence that has it "
        "(a component of this assembly, or a part inside a sub-assembly)"
    )
    host_part_id: uuid.UUID = Field(
        description="The part the occurrence placed when the face was picked: "
        "another part there is an error, never a face by guess"
    )
    place: Placement = Field(
        description="The held component's last good place, in the host part's frame"
    )
    gap_mm: float = Field(
        default=0.0,
        allow_inf_nan=False,
        description="From the face to the held component's origin, along the face's "
        "outward normal (mm). It never changes; the place along the normal does.",
    )


class ComponentStart(BaseModel):
    """Where a new component starts: on a flat face of another one, and held there."""

    face: MateFaceRef = Field(
        description="The face, in its part's frame, and the occurrence that has it"
    )
    host_placement: Placement = Field(
        description="Where that part stands in the assembly now, as last solved"
    )

    @model_validator(mode="after")
    def _has_directions(self) -> Self:
        q, n = self.host_placement.orientation, self.face.signature.normal
        c, p = self.face.signature.centroid, self.host_placement.position
        for length in (math.hypot(q.x, q.y, q.z, q.w), math.hypot(n.x, n.y, n.z)):
            if not 1e-6 < length < math.inf:
                raise ValueError("the face or its part has no direction")
        if not all(map(math.isfinite, (c.x, c.y, c.z, p.x, p.y, p.z))):
            raise ValueError("the face or its part is nowhere")
        return self


class HoldPlaceItem(BaseModel):
    """One held component's new last good place. It carries the whole hold: the place
    is stored only while the component is still held exactly so."""

    instance_id: uuid.UUID
    hold: ComponentHold = Field(
        description="The hold, with the new `place` in the host part's frame"
    )
    placement: Placement = Field(
        description="The same place in the assembly, where the component stands "
        "once its host is gone"
    )


class HoldPlaceWrite(BaseModel):
    """``POST /api/v1/assemblies/{id}/holds/places`` (documents).

    Metadata, not an edit: no undo step and no ``doc_version`` bump, as for the last
    value of an in-context link."""

    items: list[HoldPlaceItem] = Field(max_length=MAX_HOLDS)


class HoldPlaceResult(BaseModel):
    """How many places were written (the rest had moved on, or were the same)."""

    written: int
    skipped: int


def same_hold(a: ComponentHold, b: ComponentHold) -> bool:
    """Whether the two hold a component the same way, wherever it was last."""
    return a.model_copy(update={"place": b.place}) == b


def start_place(face: PlanarFaceSignature) -> Placement:
    """The place of a component started on *face*, in the frame of the face's part: its
    origin at the face's center and its Z straight out. On a face that stands up, Y is
    up; on one that lies flat, X is the part's X."""
    n = face.normal
    length = math.sqrt(n.x * n.x + n.y * n.y + n.z * n.z)
    z = (n.x / length, n.y / length, n.z / length)
    # What X is square to, beside the normal: the part's Z, or its Y where the face
    # lies flat. Within a degree of flat counts as flat.
    flat = math.hypot(z[0], z[1]) < 0.02
    x = _unit(_cross((0.0, math.copysign(1.0, z[2]), 0.0) if flat else _UP, z))
    y = _cross(z, x)
    return Placement(position=face.centroid, orientation=_quaternion(x, y, z))


def standing(host: Placement, place: Placement) -> Placement:
    """*place*, in the frame of a part that stands at *host*, in the assembly."""
    (a, aw), (b, bw) = _quat(host.orientation), _quat(place.orientation)
    p = (place.position.x, place.position.y, place.position.z)
    half = _cross(a, p)
    t = (2.0 * half[0], 2.0 * half[1], 2.0 * half[2])
    u = _cross(a, t)
    at = host.position
    xyz = _cross(a, b)
    return Placement(
        position=Vec3(
            x=at.x + p[0] + aw * t[0] + u[0],
            y=at.y + p[1] + aw * t[1] + u[1],
            z=at.z + p[2] + aw * t[2] + u[2],
        ),
        orientation=Quat(
            x=aw * b[0] + bw * a[0] + xyz[0],
            y=aw * b[1] + bw * a[1] + xyz[1],
            z=aw * b[2] + bw * a[2] + xyz[2],
            w=aw * bw - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
        ),
    )


_V = tuple[float, float, float]
_UP: _V = (0.0, 0.0, 1.0)


def _cross(a: _V, b: _V) -> _V:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def _unit(a: _V) -> _V:
    length = math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])
    return (a[0] / length, a[1] / length, a[2] / length)


def _quat(q: Quat) -> tuple[_V, float]:
    length = math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w)
    return (q.x / length, q.y / length, q.z / length), q.w / length


def _quaternion(x: _V, y: _V, z: _V) -> Quat:
    """The rotation whose columns are *x*, *y* and *z*."""
    squares = (
        1.0 + x[0] - y[1] - z[2],
        1.0 - x[0] + y[1] - z[2],
        1.0 - x[0] - y[1] + z[2],
        1.0 + x[0] + y[1] + z[2],
    )
    # From the largest part, so nothing is divided by almost zero.
    largest = max(range(4), key=lambda i: squares[i])
    half = 2.0 * math.sqrt(squares[largest])
    parts = {
        0: (half / 4, (y[0] + x[1]) / half, (z[0] + x[2]) / half, (y[2] - z[1]) / half),
        1: ((y[0] + x[1]) / half, half / 4, (z[1] + y[2]) / half, (z[0] - x[2]) / half),
        2: ((z[0] + x[2]) / half, (z[1] + y[2]) / half, half / 4, (x[1] - y[0]) / half),
        3: ((y[2] - z[1]) / half, (z[0] - x[2]) / half, (x[1] - y[0]) / half, half / 4),
    }[largest]
    return Quat(x=parts[0], y=parts[1], z=parts[2], w=parts[3])


def _absent(value: object) -> bool:
    return value is None


def _drop_default(schema: dict[str, Any]) -> None:
    schema.pop("default", None)


def hold_field() -> Any:
    """A component's optional ``hold``; omitted while there is none."""
    return Field(
        default=None,
        exclude_if=_absent,
        json_schema_extra=_drop_default,
        description="The face this component is held on, if any: it then moves with "
        "that component, and `placement` is only where it stands without it",
    )


#: Why a held component's face was not found. ``host_missing``: its component is no
#: longer in the assembly; ``host_replaced``: it shows another part;
#: ``host_failed``: its part has no body; ``face_gone``; ``face_tilted``: it no
#: longer faces the way it did; ``face_split``: its pieces are at several heights;
#: ``cycle``: the holds make a loop.
HoldReason = Literal[
    "host_missing",
    "host_replaced",
    "host_failed",
    "face_gone",
    "face_tilted",
    "face_split",
    "cycle",
]


class HoldStatus(BaseModel):
    """How one component's hold resolved. ``error`` keeps its last good place."""

    instance_id: uuid.UUID = Field(description="The held component")
    host_instance_id: uuid.UUID = Field(description="The occurrence it is held on")
    state: Literal["ok", "error"]
    reason: HoldReason | None = None
    message: str | None = None
    place: Placement = Field(description="Its place in the host part's frame")
    placement: Placement = Field(description="The same place in the assembly")
    changed: bool = Field(
        default=False, description="Whether `place` differs from the one sent"
    )
