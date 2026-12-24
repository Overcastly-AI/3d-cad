"""Rib preview DTOs: the rib a Rib or Web would add, before it is written.

``POST /api/v1/rib-preview`` (gateway ``/api/v1/geometry/rib-preview``) builds
``params`` on the last-good body of ``tree`` (the tree BEFORE the rib) with the
feature's own evaluator. A To Next rib ends where the body is, which only the
kernel knows, so the dialog draws the kernel's answer rather than a guess; a
rib the feature would refuse comes back as the same typed ``error``.
"""

from pydantic import BaseModel, Field

from loft_wire.features import EvaluateTreeRequest, FeatureError
from loft_wire.geometry import Vec3
from loft_wire.rib import RibParamsV1


class RibPreviewRequest(BaseModel):
    """Build the rib *params* describes on the last-good body of *tree*."""

    tree: EvaluateTreeRequest = Field(
        description="The feature tree before the rib: its sketch and its walls"
    )
    params: RibParamsV1 = Field(description="The rib to preview")


class RibPreviewResult(BaseModel):
    """The material the rib adds, drawable, or why it cannot be built."""

    triangles: list[float] = Field(
        description="World-mm triangle soup of the added material: nine "
        "numbers (three x, y, z corners) per triangle, outward-facing"
    )
    edges: list[list[Vec3]] = Field(
        description="World-mm polyline of each edge of the added material"
    )
    volume_mm3: float = Field(ge=0, description="Volume the rib adds, mm^3")
    error: FeatureError | None = Field(
        default=None,
        description="The refusal the feature would carry; the rest is empty",
    )
