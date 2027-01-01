"""The shape before one step of a part, and what the step added and cut.

The timeline draws it over the model while the pointer rests on a step
(``docs/design/timeline``, "The shape before a step"). A read: the rollback bar,
the stored part and the undo history are never touched, and a step past the bar is
answered like any other.

``GET /api/v1/parts/{id}/features/{feature_id}/shape`` answers a :class:`StepShape`.
Its meshes are GLBs, fetched like any other from ``GET /api/v1/meshes/{id}``.
Behind the gateway, documents says which tree and which of its entries are the step
(:class:`StepShapeRequest`: a custom feature is several), and geometry builds it.
"""

from typing import Literal, Self

from pydantic import BaseModel, Field, model_validator

from loft_wire.features import EvaluateTreeRequest

#: A part with more entries than this gets its first answer without waiting for the
#: added and cut solids, which take 0.5 to 1.1 s at 200 features.
STEP_SHAPE_SOLIDS_AT_ONCE = 100

STEP_SHAPE_SOLIDS_DESCRIPTION = (
    "Wait for the added and cut solids. Without it, a part of more than "
    f"{STEP_SHAPE_SOLIDS_AT_ONCE} features may answer `solids: later`, with the "
    "faces the step made instead: draw those, then ask again with `solids=true`."
)


class StepShapeRequest(BaseModel):
    """Entries ``start`` to ``end`` (exclusive) of *tree* are the step."""

    tree: EvaluateTreeRequest = Field(
        description="The part's whole tree, not only up to the step: what is cached "
        "for the open part is cached under it"
    )
    start: int = Field(ge=0, description="How many entries come before the step")
    end: int = Field(ge=0, description="How many there are up to and with it")
    solids: bool = Field(default=False, description=STEP_SHAPE_SOLIDS_DESCRIPTION)

    @model_validator(mode="after")
    def _within_the_tree(self) -> Self:
        if not self.start <= self.end <= len(self.tree.features):
            raise ValueError("the step must lie within the tree")
        return self


class StepShape(BaseModel):
    """The part before one step, and what the step changed."""

    tree_version: int = Field(description="The version of the part this is of")
    status: Literal["ok", "error", "skipped", "suppressed"] = Field(
        description="How the step itself built. Only for `ok` is there more than the "
        "shape before it. A custom feature is `error` when one of its features "
        "failed; what its other features changed is then not given"
    )
    before_mesh_id: str | None = Field(
        description="The part before the step. Null means exactly one thing: there "
        "is no body before it, as for the first step"
    )
    added_mesh_id: str | None = Field(
        default=None, description="The material the step added; null when none"
    )
    removed_mesh_id: str | None = Field(
        default=None, description="The material the step cut away; null when none"
    )
    added_mm3: float = Field(default=0.0, ge=0, description="Volume of the added solid")
    removed_mm3: float = Field(default=0.0, ge=0, description="Volume of the cut solid")
    faces_mesh_id: str | None = Field(
        default=None,
        description="The faces the step made, given only while `solids` is not "
        "`ready`; null when it made none",
    )
    solids: Literal["ready", "later", "failed"] = Field(
        default="ready",
        description="`ready`: the added and cut fields are final. `later`: ask again "
        "with `solids=true`. `failed`: they cannot be made; draw the faces",
    )
