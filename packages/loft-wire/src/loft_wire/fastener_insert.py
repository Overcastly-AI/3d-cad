"""Insert > Fastener (FASTENER-LIBRARY, RESEARCH §36): the preview and the write.

One insert places one fastener, or a whole stack (FASTENER-STACKS, RESEARCH
§38), in each picked hole: each library part is found or made, and every member
is seated on the face around a rim by a rigid joint of its own. The head side
is jointed to the picked rim and the nut side to the rim where the hole comes
out, so both follow their plates. It is one write and one undo step.
"""

import uuid
from typing import Self

from pydantic import BaseModel, Field, model_validator

from loft_wire.assemblies import (
    AssemblyGraphResponse,
    EvaluatedInstance,
    Placement,
)
from loft_wire.component_patterns import MAX_PATTERN_COUNT
from loft_wire.fastener_member import FastenerRole
from loft_wire.fastener_stack import (
    FastenerStack,
    reject_washer_under_countersunk,
)
from loft_wire.fasteners import FastenerSpec, standard_lengths
from loft_wire.joints import JointOrigin
from loft_wire.signatures import WritesReferences

#: Most holes of one insert.
MAX_FASTENER_HOLES = 100


class FastenerPreview(BaseModel):
    """A fastener that is not stored yet, ready to append to an evaluation."""

    designation: str
    instance: EvaluatedInstance = Field(
        description="The fastener as an evaluation carries it. The caller copies "
        "it once per hole under ids of its own."
    )
    seat: JointOrigin = Field(
        description="The fastener's side of its joint. `instance_id` is "
        "`instance`'s; the caller replaces it with each copy's."
    )


class FastenerHole(BaseModel):
    """One hole to put a fastener in."""

    origin: JointOrigin = Field(
        description="The hole's rim (`circle_centre`): the fastener seats on the "
        "face around it, its head on the side that face looks to. `flip` puts "
        "the head on the other side."
    )
    placement: Placement | None = Field(
        default=None,
        description="Where the preview solved the fastener, so it does not jump; "
        "the joint decides in any case.",
    )
    far: JointOrigin | None = Field(
        default=None,
        description="Where the hole comes out: the rim (`circle_centre`) on the "
        "far face of the last part it goes through, which the stack's nut (and "
        "its washer) seats on. Required when the stack has a nut.",
    )
    stack_placements: dict[FastenerRole, Placement] = Field(
        default_factory=dict[FastenerRole, Placement],
        description="As `placement`, for the washers and nut of the stack.",
    )
    every_hole: bool = Field(
        default=False,
        description="Repeat what goes in this hole at every hole like it on the "
        "same face, as one hole-driven pattern of the whole stack.",
    )

    @model_validator(mode="after")
    def _a_rim(self) -> Self:
        for origin in (self.origin, self.far):
            if origin is not None and origin.kind != "circle_centre":
                raise ValueError("a fastener goes in a hole: pick the hole's round rim")
        return self


class FastenerInsert(WritesReferences):
    """``POST /api/v1/assemblies/{id}/fasteners``."""

    expected_version: int = Field(
        ge=0, description="Optimistic-concurrency guard on the assembly's doc_version"
    )
    fastener: FastenerSpec
    stack: FastenerStack | None = Field(
        default=None,
        description="What goes under the head and on the far side with "
        "`fastener`, in its size. Null inserts `fastener` alone.",
    )
    holes: list[FastenerHole] = Field(min_length=1, max_length=MAX_FASTENER_HOLES)
    driven_counts: list[int] = Field(
        default_factory=list[int],
        max_length=MAX_FASTENER_HOLES,
        description="How many holes each `every_hole` pattern fills, in hole "
        "order, as geometry counted them. Set by the gateway; a client's value "
        "is replaced.",
    )

    @model_validator(mode="after")
    def _a_stack_is_built_on_a_screw(self) -> Self:
        reject_washer_under_countersunk(self.fastener, self.stack)
        if self.stack is not None:
            if not standard_lengths(self.fastener.kind, self.fastener.size):
                raise ValueError("a washer or nut goes with a screw or bolt")
            if self.stack.nut and any(hole.far is None for hole in self.holes):
                raise ValueError(
                    "a nut needs the far side of its hole, and one hole has none"
                )
        if any(not 1 <= n <= MAX_PATTERN_COUNT for n in self.driven_counts):
            raise ValueError("a pattern's hole count is out of range")
        return self


class FastenerInsertResponse(BaseModel):
    part_id: uuid.UUID = Field(
        description="The library part of `fastener`, which every hole instances"
    )
    part_created: bool = Field(
        description="False when a part of this size already existed and was reused"
    )
    instance_ids: list[uuid.UUID] = Field(
        description="The new instances, hole by hole: the fastener, then its head "
        "washer, nut washer and nut, those it has"
    )
    graph: AssemblyGraphResponse
