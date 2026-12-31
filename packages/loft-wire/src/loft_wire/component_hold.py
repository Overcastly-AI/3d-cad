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

import uuid
from typing import Any, Literal

from pydantic import BaseModel, Field

from loft_wire.assembly_mates import MateFaceRef
from loft_wire.placement import Placement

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
