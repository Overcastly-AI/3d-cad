"""Change a placed fastener in place (FASTENER-RESIZE, RESEARCH §38).

Toolbox's Edit Component and Fusion's Edit Fastener: another size, length or
type, or other washers and nut, for one fastener or for several at once. The
instance stays the same one, so its mates, patterns, mirrors and place in the
parts list do too; only the library part it shows is another. Washers and nuts
the edit adds or takes away join and leave the screw's patterns with it.
"""

import uuid
from typing import Self

from pydantic import BaseModel, Field, model_validator

from loft_wire.assemblies import AssemblyGraphResponse, EvaluateAssemblyRequest
from loft_wire.fastener_insert import MAX_FASTENER_HOLES
from loft_wire.fastener_stack import (
    FastenerStack,
    reject_washer_under_countersunk,
)
from loft_wire.fasteners import FastenerSpec, standard_lengths
from loft_wire.joints import JointOrigin
from loft_wire.signatures import WritesReferences


class FastenerEditTarget(BaseModel):
    """One placed fastener to change."""

    instance_id: uuid.UUID = Field(
        description="The screw of the stack, or the fastener on its own"
    )
    origin: JointOrigin | None = Field(
        default=None,
        description="Seat the head side on this rim instead of the one it is on.",
    )
    far: JointOrigin | None = Field(
        default=None,
        description="The rim (`circle_centre`) where the hole comes out: needed "
        "when the edit gives a nut to a stack that has none.",
    )

    @model_validator(mode="after")
    def _rims(self) -> Self:
        for origin in (self.origin, self.far):
            if origin is not None and origin.kind != "circle_centre":
                raise ValueError("a fastener goes in a hole: pick the hole's round rim")
        return self


class FastenerEdit(WritesReferences):
    """``PATCH /api/v1/assemblies/{id}/fasteners``: what every target becomes.

    ``POST .../fasteners/edit-preview`` takes the same body and stores nothing.
    """

    expected_version: int = Field(
        ge=0, description="Optimistic-concurrency guard on the assembly's doc_version"
    )
    fastener: FastenerSpec
    stack: FastenerStack | None = Field(
        default=None,
        description="The washers and nut each target has after the edit. Null "
        "leaves the fastener alone in its hole.",
    )
    targets: list[FastenerEditTarget] = Field(
        min_length=1, max_length=MAX_FASTENER_HOLES
    )

    @model_validator(mode="after")
    def _one_stack_each(self) -> Self:
        ids = [target.instance_id for target in self.targets]
        if len(set(ids)) != len(ids):
            raise ValueError("a fastener is named twice")
        reject_washer_under_countersunk(self.fastener, self.stack)
        if self.stack is not None and not standard_lengths(
            self.fastener.kind, self.fastener.size
        ):
            raise ValueError("a washer or nut goes with a screw or bolt")
        return self


class FastenerEditPreview(BaseModel):
    """The assembly as the edit would leave it, ready to evaluate. Not stored."""

    request: EvaluateAssemblyRequest
    instance_ids: list[uuid.UUID] = Field(
        description="Every changed or added instance, target by target. Added "
        "ones have ids of this preview only."
    )


class FastenerEditResponse(BaseModel):
    instance_ids: list[uuid.UUID] = Field(
        description="Every changed or added instance, target by target"
    )
    graph: AssemblyGraphResponse
