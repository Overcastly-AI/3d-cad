"""Insert > Fastener (FASTENER-LIBRARY, RESEARCH §36): the preview and the write.

One insert places one fastener in each picked hole: the library part is found
or made, and each hole gets an instance seated on the face around its rim by a
rigid joint. It is one write and one undo step.
"""

import uuid
from typing import Self

from pydantic import BaseModel, Field, model_validator

from loft_wire.assemblies import (
    AssemblyGraphResponse,
    EvaluatedInstance,
    Placement,
)
from loft_wire.fasteners import FastenerSpec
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

    @model_validator(mode="after")
    def _a_rim(self) -> Self:
        if self.origin.kind != "circle_centre":
            raise ValueError("a fastener goes in a hole: pick the hole's round rim")
        return self


class FastenerInsert(WritesReferences):
    """``POST /api/v1/assemblies/{id}/fasteners``."""

    expected_version: int = Field(
        ge=0, description="Optimistic-concurrency guard on the assembly's doc_version"
    )
    fastener: FastenerSpec
    holes: list[FastenerHole] = Field(min_length=1, max_length=MAX_FASTENER_HOLES)


class FastenerInsertResponse(BaseModel):
    part_id: uuid.UUID = Field(description="The library part every hole instances")
    part_created: bool = Field(
        description="False when a part of this size already existed and was reused"
    )
    instance_ids: list[uuid.UUID] = Field(description="The new instances, per hole")
    graph: AssemblyGraphResponse
