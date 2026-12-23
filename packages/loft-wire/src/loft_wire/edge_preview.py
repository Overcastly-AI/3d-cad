"""Edge-selection preview DTOs: which edges a fillet/chamfer selector takes.

``POST /api/v1/edge-preview`` (gateway ``/api/v1/geometry/edge-preview``)
resolves an :data:`~loft_wire.edge_selectors.EdgeSelector` against the last-good
body of ``tree`` (the tree BEFORE the fillet: the body it will round) exactly as
evaluation does, and returns the edges with their polylines, so the dialog can
light them before Apply, as Fusion 360 and SolidWorks highlight a rule's edges.

``chained`` marks an edge the selector did not name but the blend will round
anyway, because OCCT carries a round along a tangent chain (its ``ChFi3d``
contour). Showing those is the point: a mis-pick that runs round a whole loop
is visible before it is built (benchmark 2026-12, enclosure note 11).

Indices are ``body.edges()`` positions of THIS tree, the same transient index
space as :class:`~loft_wire.overlay.OverlayEdge`; the stored reference is the
selector itself.
"""

from pydantic import BaseModel, Field

from loft_wire.edge_selectors import EdgeSelector, FeatureWarning
from loft_wire.features import EvaluateTreeRequest
from loft_wire.geometry import Vec3


class EdgePreviewRequest(BaseModel):
    """Resolve *edges* on the last-good body of *tree*."""

    tree: EvaluateTreeRequest = Field(
        description="The feature tree whose last-good body the selector "
        "resolves against (the tree before the fillet/chamfer)"
    )
    edges: EdgeSelector = Field(description="The selector to preview")
    chamfer: bool = Field(
        default=False,
        description="Read tangent chains with the chamfer builder (a chamfer "
        "dialog) rather than the fillet builder",
    )


class PreviewEdge(BaseModel):
    """One edge the selector takes, drawable."""

    index: int = Field(description="Transient body.edges() index (this tree)")
    polyline: list[Vec3] = Field(
        description="World-mm polyline at the tree's linear_deflection"
    )
    chained: bool = Field(
        description="Not named by the selector, but rounded anyway: the "
        "blend carries the round along this edge's tangent chain"
    )


class EdgePreviewResult(BaseModel):
    """The edges a selector takes, or why it takes none."""

    edges: list[PreviewEdge] = Field(
        description="Selected edges then chained ones, body.edges() order "
        "within each group"
    )
    warning: FeatureWarning | None = Field(
        default=None,
        description="Set when a RULE finds no edge (rule_no_edges): the same "
        "warning the feature would carry",
    )
    error: str | None = Field(
        default=None,
        description="Why the selector cannot be resolved (a picked edge that "
        "no longer exists, a predicate that matches nothing): the message the "
        "feature's error would carry",
    )
