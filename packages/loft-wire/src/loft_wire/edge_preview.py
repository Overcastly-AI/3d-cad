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

Each edge says what CORNER it makes (concave or convex) and which PICK took it,
so the dialog can name a pick ("Edge 3 · 42.0 mm · concave, +5 tangent") and a
concave/convex mix-up reads before it is built.

``POST /api/v1/blend-preview`` (gateway ``/api/v1/geometry/blend-preview``)
goes one step further: it BUILDS the blend on that body with the kernel calls
the feature makes and returns the mesh of the result, with the faces the blend
created marked concave or convex, or the feature's own error and the edges that
fail. Nothing is stored in the tree and the body before it is never changed.

Indices are ``body.edges()`` positions of THIS tree, the same transient index
space as :class:`~loft_wire.overlay.OverlayEdge`; the stored reference is the
selector itself.
"""

from typing import Literal

from pydantic import BaseModel, Field, FiniteFloat

from loft_wire.edge_selectors import EdgeSelector, FeatureWarning
from loft_wire.features import EvaluateTreeRequest
from loft_wire.geometry import Vec3

#: What an edge's two faces make there: ``concave`` (a blend ADDS material),
#: ``convex`` (it removes material), ``mixed`` (one, then the other, along the
#: edge), or ``other`` (tangent faces, a seam: nothing a blend reads as a corner).
BlendCorner = Literal["concave", "convex", "mixed", "other"]

BlendSizeFit = Literal["too_large", "unsure", "unrelated"]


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
    corner: BlendCorner = Field(description="The corner this edge's faces make")
    length_mm: float = Field(description="The edge's length")
    pick: int | None = Field(
        default=None,
        description="For PICKED edges: the position in ``edges.refs`` of the "
        "pick that takes this edge (the pick itself, or the one whose tangent "
        "chain reaches it); null for a predicate or rule",
    )
    is_pick: bool = Field(
        default=False,
        description="This edge IS the pick ``pick`` names, not one its "
        "tangent chain reached",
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


class BlendPreviewRequest(EdgePreviewRequest):
    """Build the draft fillet/chamfer *edges* + *size_mm* on *tree*'s body."""

    size_mm: FiniteFloat = Field(
        gt=0,
        description="The fillet radius, or the chamfer distance when ``chamfer``",
    )


class BlendPreviewFace(BaseModel):
    """One face of the previewed body the blend created."""

    index: int = Field(description="Face ordinal in the previewed mesh")
    corner: BlendCorner = Field(
        description="The corner it blends: ``concave`` added material, "
        "``convex`` removed it"
    )


class BlendPreviewResult(BaseModel):
    """The part with the draft blend applied, or why it cannot be built."""

    mesh_glb_id: str | None = Field(
        default=None,
        description="Content address of the previewed part's mesh (every body), "
        "fetched like any body mesh; null when the blend was not built",
    )
    faces: list[BlendPreviewFace] = Field(
        default_factory=list[BlendPreviewFace],
        description="The faces the blend created, by ordinal",
    )
    error: str | None = Field(
        default=None,
        description="Why the blend cannot be built: the message the feature's "
        "error (or a rule's no-edge warning) would carry",
    )
    size_fit: BlendSizeFit = Field(
        default="unrelated",
        description="Whether ``size_mm`` is why the blend fails: ``too_large`` (the "
        "same edges build at a small size), ``unsure`` (the kernel gave no reason), "
        "or ``unrelated`` (``error`` says another one)",
    )
    fail_together: bool = Field(
        default=False,
        description="Each of ``failed_edges`` builds alone at ``size_mm``; they "
        "fail as a set",
    )
    failed_edges: list[int] = Field(
        default_factory=list[int],
        description="When the kernel can tell: the edges that fail, as "
        "``PreviewEdge.index`` of the same tree and selector",
    )
