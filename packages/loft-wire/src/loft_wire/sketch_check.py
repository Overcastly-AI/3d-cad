"""The over-definition check: is this sketch over-defined, and by what?

``POST /api/v1/sketch/check`` takes a whole :class:`~loft_wire.sketch.SketchDefinition`
(what the user would have after adding a dimension or relation) and says at once
whether it would over-define the sketch, as SolidWorks and Fusion 360 do, so the
sketcher can offer to make a dimension driven. Stateless; nothing is solved or
stored for the caller.
"""

from pydantic import BaseModel, Field

from loft_wire.sketch import SketchOverconstraintClass


class SketchCheckResult(BaseModel):
    """``classification`` is null when nothing is over-defined."""

    classification: SketchOverconstraintClass | None = Field(
        description="'redundant': it solves, but the named dimensions only agree "
        "by coincidence, so changing one on its own breaks the sketch. "
        "'conflicting': no solution as it stands. null: not over-defined."
    )
    constraints: list[int] = Field(
        description="Input-order indices into the sketch's constraints that are "
        "over-defined together; deleting any one of them, or making a named "
        "dimension driven, resolves the group. Empty when nothing could be "
        "singled out."
    )
