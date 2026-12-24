"""The projected 2D edges of a drawing view.

Split out of :mod:`loft_wire.drawings` (FILE-SIZE-RATCHET) and re-exported from
there, so ``from loft_wire.drawings import ProjectedViewEdge`` keeps working.
"""

from typing import Literal

from pydantic import BaseModel, Field

from loft_wire.features import EdgeSignature
from loft_wire.twist import is_none

#: An unfolded flat-pattern edge's ROLE (sheet-metal.md §6): a ``body`` edge is a
#: real cut outline; a ``bend`` edge is a fold line (rendered as its own dashed-blue
#: stroke, not a visible/hidden BODY-edge distinction). Additive to
#: :class:`ProjectedViewEdge` (defaulting ``body``), so every existing HLR view is
#: unaffected — the ONE new field the flat-pattern reuse needs (§6).
EdgeRole = Literal["body", "bend"]

#: The neutral 2D primitive kinds an HLR-projected edge classifies into (design
#: §1.3) — the boundary twin of ``geometry.drawings.project.EdgePrimitive``. Real
#: lines and circles stay EXACT (a diameter dimension reads a true radius, §1.1);
#: only a genuinely free-form curve degrades to a sampled ``polyline``.
ProjectedEdgePrimitive = Literal["line", "circle", "arc", "polyline"]


class ProjectedPoint(BaseModel):
    """A 2D point of a projected view edge, in view-plane mm at the view's scale.

    View-local millimetres (model-mm x the view scale, design §9 q4) — NOT yet
    placed at a sheet position (sheet layout is a later slice). A projected edge's
    endpoints, midpoint, centre, and polyline sample points are all this type.
    """

    x_mm: float = Field(description="X in the view plane (mm, model-mm x scale)")
    y_mm: float = Field(description="Y in the view plane (mm, model-mm x scale)")


class SectionFaceLoop(BaseModel):
    """One section cross-section face as canonical projected boundary loops (§5/§6).

    A section view's cut face, projected into the view plane (view mm at the view's
    scale — the SAME frame as the view's ``edges``, so the hatch lands on the drawn
    outline). ``outer`` is the face's outer boundary; ``holes`` are its interior (bore)
    boundaries. Each loop is a closed polyline pinned to a deterministic start vertex
    and winding (outer CCW, holes CW in the view frame, drawings-section.md §6) so the
    payload is byte-stable regardless of OCCT's edge order. The compose layer generates
    the crosshatch from these loops (even-odd scanline clip: holes carve gaps); the
    projection layer stays purely geometry. Empty for every non-section view — additive,
    so existing views are unaffected (the ``bend_table`` pattern).
    """

    outer: list[ProjectedPoint] = Field(
        description="The face's outer boundary as a closed projected polyline"
    )
    holes: list[list[ProjectedPoint]] = Field(
        default_factory=list["list[ProjectedPoint]"],
        description="Interior (bore) boundaries, each a closed projected polyline",
    )
    body: int = Field(
        default=0, ge=0, description="Which body of the part (hatch varies per body)"
    )


class ProjectedViewEdge(BaseModel):
    """One classified 2D edge of a projected view (design §1.3) — a neutral
    primitive, never a kernel handle (the boundary twin of
    ``geometry.drawings.project.ProjectedEdge``).

    ``visible`` distinguishes solid-drawn (``True``) from hidden/dashed (``False``,
    occluded). ``start``/``end`` are the canonical (orientation-independent)
    endpoints and ``midpoint`` a point ON the edge. ``center``/``radius`` are
    populated for ``circle``/``arc`` (a real projected circle a Ø/radius dimension
    reads off, §1.1); ``points`` holds the sampled vertices of a ``polyline``
    (empty for the analytic kinds). Edges arrive in the canonical total order
    (§1.4) — a consumer serialising them verbatim gets byte-deterministic output.
    """

    primitive: ProjectedEdgePrimitive = Field(description="Neutral 2D primitive kind")
    visible: bool = Field(
        description="True = solid (visible); False = dashed (hidden/occluded)"
    )
    start: ProjectedPoint = Field(description="Canonical first endpoint")
    end: ProjectedPoint = Field(description="Canonical second endpoint")
    midpoint: ProjectedPoint = Field(
        description="A point ON the edge (orientation-independent)"
    )
    center: ProjectedPoint | None = Field(
        default=None, description="Circle/arc centre (null for line/polyline)"
    )
    radius: float | None = Field(
        default=None, description="Circle/arc radius, mm x scale (null otherwise)"
    )
    points: list[ProjectedPoint] = Field(
        default_factory=list["ProjectedPoint"],
        description="Sampled polyline vertices (empty for line/circle/arc)",
    )
    edge_role: EdgeRole = Field(
        default="body",
        description="Outline role (sheet-metal.md §6): 'body' = a real cut edge "
        "(every HLR view edge, the default — additive so existing consumers are "
        "unaffected); 'bend' = a flat-pattern fold line, rendered as its own dashed-"
        "blue stroke rather than the visible/hidden BODY-edge styling. Orthogonal to "
        "`visible` (a bend line is neither a solid nor an occluded body edge).",
    )
    source_edge: EdgeSignature | None = Field(
        default=None,
        description="The MODEL edge this projected edge provenance-maps to (design "
        "§3.3) — the shipped EdgeSignature a dimension names (the SAME fingerprint a "
        "`concentric` mate and a picked-edge fillet use). Null when the edge has no "
        "single clean model source: a silhouette/outline edge (§1.5), a genuinely "
        "free-form projection, or an ambiguous coincident projection. A pick on a "
        "dimensionable edge yields this ref directly (design §3.3 / §5 form 1).",
    )
    dimensionable: bool = Field(
        default=False,
        description="True iff `source_edge` is a single unambiguous model edge, so a "
        "dimension may attach to this projected edge (design §3.3). False for "
        "silhouette/outline edges and ambiguous coincident projections — HONEST "
        "un-dimensionability rather than a wrong signature (§1.5).",
    )
    start_is_end_a: bool | None = Field(
        default=None,
        description="For a STRAIGHT dimensionable edge (design §3.3): True iff this "
        "edge's canonical `start` projected point corresponds to `source_edge`'s "
        "canonical `end_a` (False → `end_b`). The model→projected endpoint "
        "correspondence the lexicographic canonicalisation of `start`/`end` would "
        "otherwise drop — it lets a point-to-point linear dimension name the correct "
        "model endpoint (`DimensionEndpointRef.endpoint`) from a picked projected end "
        "WITHOUT re-deriving the view frame + projection. Null for a non-straight "
        "edge (circle/arc/polyline) or any edge with no single clean model source "
        "(silhouette/free-form/ambiguous, §1.5) — same optional-provenance style as "
        "`source_edge`.",
    )
    hole_rim: bool | None = Field(
        default=None,
        description="For a CIRCULAR dimensionable edge: True when it is a rim of a "
        "hole (the cylinder it bounds is hollow), False when it is the rim of a boss "
        "or shaft, which has no hole to call out. A client offers a hole callout only "
        "when this is not False. Null when there is no cylinder to read (a flat "
        "pattern, a non-circular edge).",
    )
    whole_start: ProjectedPoint | None = Field(
        default=None,
        exclude_if=is_none,
        description="Set with `whole_end` on a hidden line that is only part of its "
        "model edge (a visible line covers the rest): the ends of the WHOLE edge, "
        "which is what a dimension on it measures and spans.",
    )
    whole_end: ProjectedPoint | None = Field(
        default=None, exclude_if=is_none, description="See `whole_start`."
    )
    round_wall: bool = Field(
        default=False,
        description="True for a STRAIGHT section edge where the cut runs along a "
        "cylinder's axis: the wall of a sectioned bore or boss. A diameter dimension "
        "may name it (`DiameterDimensionParams.edge`) and reads the true diameter "
        "across the cut (DRAW-SECTION-DIM).",
    )
