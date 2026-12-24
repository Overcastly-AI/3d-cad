"""Dimension measurement — resolve a dimension's model refs and MEASURE the true
value FROM THE MODEL (design §3.1/§3.2/§3.3).

A drawing dimension names MODEL geometry with the shipped
:class:`~loft_wire.features.EdgeSignature` (the SAME fingerprint a
``concentric`` mate and a picked-edge fillet use — design §3.3). This module
resolves that ref against the view's evaluated body with the shipped
:func:`geometry.kernel.edges.resolve_edge` (exactly one or an honest error) and
measures the value off the EXACT 3D B-rep — never the foreshortened 2D
projection (design §3.1). ``linear``/``diameter``/``radius`` are millimetres,
``angular`` is degrees.

Foreshortening (design §3.2): the measured value is ALWAYS the model-true value,
but a feature not parallel to the view plane would *draw* shorter than reality — a
real footgun. The result carries a ``foreshortened`` flag (measured against the
SAME view normal :func:`geometry.drawings.project.view_normal` the projection
uses) so the UI can warn "dimension this in a true-size view". The flag is the
warning; the number stays honest.

Surviving the edit it measures (audit N1, topological-naming §11): the ref resolves
through :func:`geometry.drawings.anchor.resolve_anchor_edge` — the shipped strict
resolver first, then, ONLY when that finds nothing, a re-match on the rebuild
invariant of the edge's curve kind (a straight edge's supporting line + overlapping
span, a circular edge's centre + angular station). So widening a plate 100 → 120
re-measures its overall-length dimension instead of destroying it. The result carries
the :class:`~loft_wire.drawings.DimensionAnchor` — the CURRENT signature(s) the
dimension now names plus which tier matched — which is also what the composer matches
against the projected edges (a re-measured dimension whose ANNOTATION still looked up
the stale signature would still vanish from the sheet).

Honest, typed failure (design §3.3/§5): a ref that no longer resolves is a
:class:`~geometry.kernel.faces.SubshapeUnresolvedError`, a congruent twin a
:class:`~geometry.kernel.faces.SubshapeAmbiguousError` — the SAME taxonomy a mate
and a fillet reuse (never a parallel one). A wrong-type ref (a diameter on a
non-circular edge, an angular on a non-straight edge) is a
:class:`DimensionTypeError`. An ``edge_to_edge`` linear whose two edges are not
parallel — so no perpendicular distance EXISTS — is a
:class:`DimensionNotParallelError` (FB-10): a wrong number on a print a shop will
cut from is worse than no number, so this one refuses rather than measures.
:func:`measure_dimension_dto` maps all four onto the neutral
:class:`~loft_wire.drawings.MeasuredDimension` error channel — never a 500.

Determinism (RESEARCH §9): resolution + measurement are pure functions of the body
and the ref; the same body + dimension yields the same value, in-process and
across a restart.
"""
# The OCP wheel ships no type stubs; the raw circle-axis accessor below is opaque
# to pyright. Scope the relaxation to this file (the geometry.drawings.project
# posture); the fully-typed Solid input + MeasuredDimension output keep the
# boundary honest.
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportUnknownParameterType=false, reportAttributeAccessIssue=false

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

from build123d import Edge, GeomType
from loft_wire.drawings import (
    AngularDimensionParams,
    CentreToCentreMeasurement,
    DiameterDimensionParams,
    DimensionAnchor,
    DimensionEndpointRef,
    DimensionParams,
    DimensionUnit,
    EdgeLengthMeasurement,
    EdgeToCentreMeasurement,
    EdgeToEdgeMeasurement,
    HoleCallout,
    HoleCalloutDimensionParams,
    LinearDimensionParams,
    MeasuredDimension,
    PointToPointMeasurement,
    RadiusDimensionParams,
    ViewProjection,
)
from loft_wire.features import EdgeSignature, FeatureError
from loft_wire.geometry import Vec3

from geometry.drawings.anchor import (
    ANCHOR_DIRECTION_SIN_TOL,
    BodyNaming,
    ResolvedAnchor,
    resolve_anchor_edge,
)
from geometry.drawings.house import ELEVATION_DIRECTIONS
from geometry.drawings.measure_holes import (
    HoleFeatures,
    HoleNotReadableError,
    NotAHoleError,
    measure_hole,
)
from geometry.drawings.project import ViewDirection, view_frame_axes, view_normal
from geometry.drawings.section_refs import source_rim
from geometry.kernel.edges import circle_axis
from geometry.kernel.faces import SubshapeAmbiguousError, SubshapeUnresolvedError
from geometry.kernel.types import BodyShape

#: How parallel to the view plane a feature must be to read TRUE-size (design
#: §3.2). A LINEAR feature is true-size when its direction is perpendicular to the
#: view normal N (``|d . N| <= tol``); a CIRCULAR feature is true-size when its
#: axis is parallel to N. A dimensionless (sin-scale) angular bound — THE SAME one the
#: durable anchor's parallelism test uses (:data:`geometry.drawings.anchor.
#: ANCHOR_DIRECTION_SIN_TOL`, itself the ``project._AXIS_PARALLEL_TOL`` /
#: ``edges._EDGE_DIRECTION_TOLERANCE`` twin), declared once and aliased here rather
#: than re-stated. Sized so an exactly-in-plane feature never flags and a
#: meaningfully-tilted one always does; documented (NOT ad-hoc — CLAUDE.md; see
#: docs/GEOMETRY-QA.md).
_FORESHORTEN_SIN_TOL = ANCHOR_DIRECTION_SIN_TOL

#: Endpoint-coincidence tolerance (mm) for detecting the shared vertex of an
#: angular dimension's two edges — the kernel edge endpoint tolerance twin.
_VERTEX_TOL_MM = 1e-6

#: How parallel two straight edges must be for an ``edge_to_edge`` perpendicular
#: distance to EXIST (FB-10): the sine of the angle between their directions —
#: ``|d_a x d_b|`` — must not exceed this. The SAME dimensionless sin-scale bound the
#: foreshortening flag and the durable anchor's parallelism test already use
#: (:data:`geometry.drawings.anchor.ANCHOR_DIRECTION_SIN_TOL`), aliased rather than
#: re-stated so "parallel" means one thing across this service. Documented, not
#: ad-hoc (CLAUDE.md; docs/GEOMETRY-QA.md).
_PARALLEL_SIN_TOL = ANCHOR_DIRECTION_SIN_TOL


class DimensionTypeError(ValueError):
    """A dimension's ref resolved, but to the WRONG kind of edge (design §3.1).

    A ``diameter``/``radius`` whose edge is not circular, or an ``angular`` whose
    edge is not a straight line. The honest "you named the wrong geometry"
    outcome, distinct from an unresolved/ambiguous ref; the boundary maps it onto
    the ``dimension_wrong_type`` code (never a 500)."""


class DimensionNotParallelError(ValueError):
    """An ``edge_to_edge`` dimension's two edges are not parallel (FB-10).

    Both refs resolved, and both are straight — but they converge or are skew, so
    there is no single perpendicular distance BETWEEN them: the separation depends
    on where along the pair you measure. The shortest distance between two skew
    lines is still a number, and stamping it would put a plausible, unusable value
    on a print that goes to a shop — the worst outcome this dimension has. So we
    refuse, in the same typed style as :class:`DimensionTypeError`; the boundary
    maps it onto the ``dimension_not_parallel`` code (never a 500, and never a
    number)."""


class DimensionNotPlaceableError(ValueError):
    """A hole-centre dimension that has no meaning in the view it was put on
    (QA-DRAWING-CENTRE-MARKS).

    A centre dimension is measured in the view plane, so it needs a view with a
    known frame (a section or flat-pattern view is not one yet) and, for an
    edge-to-centre dimension, an edge that the view draws as a line rather than a
    point. The boundary maps it onto the composer's ``dimension_not_placeable`` code,
    whose sheet caption already says the fix: re-pick it in a view that shows it."""


@dataclass(frozen=True)
class DimensionValue:
    """A measured dimension value (design §3) — model-true, with the §3.2 flag.

    ``value`` is millimetres for ``linear``/``diameter``/``radius`` and degrees for
    ``angular`` (``unit`` disambiguates). ``foreshortened`` is set when the measured
    feature is not parallel to the view plane — the value is STILL model-true.
    ``anchor`` says WHERE on the current body the reference(s) landed and whether the
    match was exact or a durable re-anchor (audit N1)."""

    value: float
    unit: DimensionUnit  # "mm" | "deg"
    foreshortened: bool
    anchor: DimensionAnchor
    hole: HoleCallout | None = None


def _anchor_dto(
    primary: ResolvedAnchor, secondary: ResolvedAnchor | None = None
) -> DimensionAnchor:
    """The boundary :class:`DimensionAnchor` for one or two resolved refs (§11).

    The reported ``tier`` is the WEAKER of the two (``durable`` if either reference
    had to be re-anchored), so a consumer never reads "exact" for a dimension that
    half-moved."""
    durable = primary.tier == "durable" or (
        secondary is not None and secondary.tier == "durable"
    )
    return DimensionAnchor(
        tier="durable" if durable else "exact",
        primary=primary.signature,
        secondary=secondary.signature if secondary is not None else None,
    )


def _sub(a: Vec3, b: Vec3) -> tuple[float, float, float]:
    return (a.x - b.x, a.y - b.y, a.z - b.z)


def _dot(a: tuple[float, float, float], b: tuple[float, float, float]) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _norm(a: tuple[float, float, float]) -> float:
    return math.sqrt(_dot(a, a))


def _unit(a: tuple[float, float, float]) -> tuple[float, float, float]:
    length = _norm(a)
    if length == 0.0:
        # A degenerate (zero-length) edge has no direction. Return the zero
        # vector rather than divide by zero — callers read it as
        # not-foreshortened / 0°, never an uncaught ZeroDivisionError → 500.
        return (0.0, 0.0, 0.0)
    return (a[0] / length, a[1] / length, a[2] / length)


def _dist(a: Vec3, b: Vec3) -> float:
    return math.dist((a.x, a.y, a.z), (b.x, b.y, b.z))


def _line_direction(sig: EdgeSignature) -> tuple[float, float, float]:
    """A straight edge's unit direction from its canonical endpoints."""
    return _unit(_sub(sig.end_b, sig.end_a))


def _linear_foreshortened(
    direction: tuple[float, float, float], normal: tuple[float, float, float]
) -> bool:
    """A linear feature is foreshortened unless it lies in the view plane —
    i.e. its direction is perpendicular to the view normal (design §3.2)."""
    return abs(_dot(_unit(direction), normal)) > _FORESHORTEN_SIN_TOL


def _circle_foreshortened(edge: Edge, normal: tuple[float, float, float]) -> bool:
    """A circular feature reads true-size only face-on — its axis parallel to the
    view normal; otherwise it foreshortens to an ellipse (design §3.2)."""
    return abs(_dot(circle_axis(edge), normal)) < 1.0 - _FORESHORTEN_SIN_TOL


def _require_circle(edge: Edge, kind: str) -> None:
    if edge.geom_type != GeomType.CIRCLE:
        raise DimensionTypeError(
            f"A {kind} dimension needs a circular edge, but the referenced edge is "
            f"{edge.geom_type}. Re-pick a circular/arc edge (design §3.1)."
        )


def _require_line(edge: Edge, which: str, kind: str = "An angular") -> None:
    if edge.geom_type != GeomType.LINE:
        raise DimensionTypeError(
            f"{kind} dimension needs two straight edges, but {which} is "
            f"{edge.geom_type}. Re-pick a straight edge (design §3.1)."
        )


def _cross(
    a: tuple[float, float, float], b: tuple[float, float, float]
) -> tuple[float, float, float]:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def _endpoint(
    ref: DimensionEndpointRef, body: BodyShape, naming: BodyNaming | None = None
) -> tuple[Vec3, ResolvedAnchor]:
    """Resolve a point-to-point endpoint ref to a world point (design §3.3).

    Names a vertex THROUGH an edge (no unshipped bare-vertex signature): resolve
    the edge (two-tier, §11), then select its canonical ``end_a``/``end_b`` from the
    CURRENT signature, so the endpoint is the same canonical end of the same edge the
    signature was authored against even when that edge has since moved/grown."""
    anchor = resolve_anchor_edge(body, ref.signature, naming=naming, need=ref.endpoint)
    sig = anchor.signature
    return (sig.end_a if ref.endpoint == "end_a" else sig.end_b), anchor


def _measure_linear(
    params: LinearDimensionParams,
    body: BodyShape,
    view: ViewProjection,
    drawn: Sequence[EdgeSignature] = (),
    naming: BodyNaming | None = None,
    frame: ViewDirection | None = None,
) -> DimensionValue:
    direction_of_view = frame or _as_direction(view)
    normal = view_normal(direction_of_view)
    source = params.measurement
    if isinstance(source, EdgeLengthMeasurement):
        resolved = resolve_anchor_edge(body, source.edge, naming=naming)
        edge = resolved.edge
        # Length is the EXACT B-rep arc length (an arc's length, a line's length) —
        # always model-true. Foreshortening only applies to a STRAIGHT edge (a
        # single direction); a curved edge's length is direction-free, never
        # flagged — so the direction is only needed inside the LINE guard (and a
        # degenerate edge never reaches `_line_direction`'s unit-vector divide).
        foreshortened = edge.geom_type == GeomType.LINE and _linear_foreshortened(
            _line_direction(resolved.signature), normal
        )
        return DimensionValue(
            value=float(edge.length),
            unit="mm",
            foreshortened=foreshortened,
            anchor=_anchor_dto(resolved),
        )
    if isinstance(source, EdgeToEdgeMeasurement):
        in_plane = frame if view == "section" else None
        return _measure_edge_to_edge(source, body, normal, naming, in_plane)
    if isinstance(source, EdgeToCentreMeasurement | CentreToCentreMeasurement):
        return _measure_centre(source, body, view, drawn, naming, frame)
    assert isinstance(source, PointToPointMeasurement)
    a, anchor_a = _endpoint(source.a, body, naming)
    b, anchor_b = _endpoint(source.b, body, naming)
    distance = _dist(a, b)
    direction = _sub(b, a)
    foreshortened = distance > 0.0 and _linear_foreshortened(direction, normal)
    if source.orientation != "aligned" and view == "section" and frame is None:
        # The section did not build, so the frame it is drawn in is unknown: the
        # top frame would print a plausible wrong number (DRAWINGS-DRAFTER).
        raise DimensionNotPlaceableError(
            "A horizontal or vertical dimension needs the section view it sits "
            "on; that view could not be built. Fix the section, or re-pick it in "
            "a standard view."
        )
    if source.orientation == "aligned" and view == "section" and frame is not None:
        # A section shows edges at different depths side by side (the cut, and what
        # is behind it), so its distances are the ones drawn: in the view plane.
        a2, b2 = _flat(_t3(a), frame), _flat(_t3(b), frame)
        foreshortened = False
        distance = math.dist(a2, b2)
    if source.orientation != "aligned":
        # Horizontal / vertical: the component along the view's own x / y axis
        # (the SolidWorks / Fusion linear-dimension orientations). The view axes of
        # front/top/right are model axes, so the value is a true model length. A
        # section measures in the frame its cut is drawn in (DRAWINGS-DRAFTER).
        _, x_dir, y_dir = view_frame_axes(direction_of_view)
        axis = x_dir if source.orientation == "horizontal" else y_dir
        distance = abs(_dot(direction, axis))
        foreshortened = view == "iso"
    return DimensionValue(
        value=distance,
        unit="mm",
        foreshortened=foreshortened,
        anchor=_anchor_dto(anchor_a, anchor_b),
    )


def _measure_edge_to_edge(
    source: EdgeToEdgeMeasurement,
    body: BodyShape,
    normal: tuple[float, float, float],
    naming: BodyNaming | None = None,
    in_plane: ViewDirection | None = None,
) -> DimensionValue:
    """The PERPENDICULAR distance between two parallel straight edges (FB-10).

    *in_plane* (a section view's frame) measures it as that view draws it: a section
    shows the cut and the edges behind it side by side, and the depth between them is
    no part of the size the reader sees.

    The wall-thickness measurement. Both refs resolve through the two-tier anchor
    like every other dimension, then:

    1. both edges must be STRAIGHT (a curve has no single direction) — otherwise
       :class:`DimensionTypeError`, the shipped ``dimension_wrong_type``;
    2. they must be PARALLEL — ``|d_a x d_b| <= _PARALLEL_SIN_TOL`` — otherwise
       :class:`DimensionNotParallelError`. A degenerate (zero-length) edge has no
       direction at all, so it refuses on the same channel rather than reading as
       trivially parallel and returning a meaningless number;
    3. the value is the length of the component of ``(p_b - p_a)`` PERPENDICULAR to
       the shared direction — i.e. the distance between the two supporting lines,
       independent of where along either edge it is taken. That independence is the
       whole point: it is what ``point_to_point`` cannot give, because two endpoints
       carry the along-wall offset as well.

    Foreshortening (design §3.2) is judged on the SEPARATION direction, exactly as
    ``point_to_point`` judges it on ``b - a``: the thickness reads true-size when the
    across-the-wall direction lies in the view plane.
    """
    resolved_a = resolve_anchor_edge(body, source.edge_a, naming=naming, need="line")
    resolved_b = resolve_anchor_edge(body, source.edge_b, naming=naming, need="line")
    _require_line(resolved_a.edge, "the first edge", "An edge-to-edge")
    _require_line(resolved_b.edge, "the second edge", "An edge-to-edge")
    sig_a = resolved_a.signature
    sig_b = resolved_b.signature

    da = _line_direction(sig_a)
    db = _line_direction(sig_b)
    if _norm(da) == 0.0 or _norm(db) == 0.0:
        raise DimensionNotParallelError(
            "An edge-to-edge dimension measures ACROSS two parallel edges, but one "
            "of the referenced edges is degenerate (zero length) and has no "
            "direction, so there is no perpendicular distance. Re-pick the edges."
        )
    sin_angle = _norm(_cross(da, db))
    if sin_angle > _PARALLEL_SIN_TOL:
        degrees = math.degrees(math.asin(min(1.0, sin_angle)))
        raise DimensionNotParallelError(
            "An edge-to-edge dimension measures the PERPENDICULAR distance between "
            f"two parallel edges, but these two meet at {degrees:.3f}deg. Their "
            "separation depends on where it is measured, so there is no single "
            "thickness to stamp. Re-pick two parallel edges, or use an angular "
            "dimension (design §3.1)."
        )

    # The perpendicular component of the offset between the two supporting lines.
    offset = _sub(sig_b.end_a, sig_a.end_a)
    along = _dot(offset, da)
    perpendicular = (
        offset[0] - along * da[0],
        offset[1] - along * da[1],
        offset[2] - along * da[2],
    )
    if in_plane is not None:
        if _linear_foreshortened(da, normal):
            raise DimensionNotPlaceableError(
                "These edges lean out of the section's plane, so it does not show the "
                "distance between them. Dimension them in a view that does."
            )
        depth = _dot(perpendicular, normal)
        perpendicular = (
            perpendicular[0] - depth * normal[0],
            perpendicular[1] - depth * normal[1],
            perpendicular[2] - depth * normal[2],
        )
    distance = _norm(perpendicular)
    foreshortened = distance > 0.0 and _linear_foreshortened(perpendicular, normal)
    return DimensionValue(
        value=distance,
        unit="mm",
        foreshortened=foreshortened,
        anchor=_anchor_dto(resolved_a, resolved_b),
    )


def _measure_diameter(
    params: DiameterDimensionParams,
    body: BodyShape,
    normal: tuple[float, float, float],
    drawn: Sequence[EdgeSignature],
    naming: BodyNaming | None = None,
) -> DimensionValue:
    resolved = resolve_anchor_edge(body, params.edge, drawn, naming, "line")
    edge = resolved.edge
    if resolved.cut is not None and edge.geom_type == GeomType.LINE:
        return _diameter_across(resolved, naming)
    _require_circle(edge, "diameter")
    return DimensionValue(
        value=2.0 * float(edge.radius),
        unit="mm",
        foreshortened=_circle_foreshortened(edge, normal),
        anchor=_anchor_dto(resolved),
    )


def _diameter_across(wall: ResolvedAnchor, naming: BodyNaming | None) -> DimensionValue:
    """The diameter of a sectioned bore or boss, taken across the cut from one wall.

    The value is the cylinder's own diameter, and only when the plane still holds its
    axis: anywhere else the two walls are drawn closer together than the diameter."""
    assert wall.cut is not None
    section = None if naming is None else naming.section
    if wall.cut.cylinder is None:
        raise DimensionTypeError(
            "A diameter dimension on a section needs the wall of a round hole or "
            "boss, but this edge is on a flat face. Use a distance instead."
        )
    opposite = None if section is None else section.across(wall.cut)
    if opposite is None:
        raise DimensionNotPlaceableError(
            "The section no longer cuts this hole or boss through its axis, so its "
            "diameter is not on this view. Move the cutting line back onto the axis, "
            "or dimension the diameter where it is seen as a circle."
        )
    return DimensionValue(
        value=2.0 * wall.cut.cylinder[2],
        unit="mm",
        foreshortened=False,
        anchor=_anchor_dto(
            wall,
            ResolvedAnchor(
                edge=opposite.edge,
                signature=opposite.signature,
                tier=wall.tier,
                cut=opposite,
            ),
        ),
    )


def _measure_radius(
    params: RadiusDimensionParams,
    body: BodyShape,
    normal: tuple[float, float, float],
    drawn: Sequence[EdgeSignature],
    naming: BodyNaming | None = None,
) -> DimensionValue:
    resolved = resolve_anchor_edge(body, params.edge, drawn, naming, "line")
    edge = resolved.edge
    _require_circle(edge, "radius")
    return DimensionValue(
        value=float(edge.radius),
        unit="mm",
        foreshortened=_circle_foreshortened(edge, normal),
        anchor=_anchor_dto(resolved),
    )


def _measure_angular(
    params: AngularDimensionParams,
    body: BodyShape,
    normal: tuple[float, float, float],
    naming: BodyNaming | None = None,
) -> DimensionValue:
    resolved_a = resolve_anchor_edge(body, params.edge_a, naming=naming, need="line")
    resolved_b = resolve_anchor_edge(body, params.edge_b, naming=naming, need="line")
    edge_a = resolved_a.edge
    edge_b = resolved_b.edge
    _require_line(edge_a, "the first edge")
    _require_line(edge_b, "the second edge")
    sig_a = resolved_a.signature
    sig_b = resolved_b.signature

    # If the two edges share a vertex, orient each AWAY from it so the measured
    # angle is the unambiguous vee angle (0,180). Two edges that meet only when
    # extended (a rounded or sectioned corner) read the angle the sheet draws: from
    # their crossing point towards each edge. Otherwise fall back to the undirected
    # angle between the two lines in [0,90] (design §3.1).
    shared, da, db = _oriented_directions(sig_a, sig_b)
    if not shared:
        drawn_from = _from_crossing(sig_a, sig_b, normal)
        if drawn_from is not None:
            shared, (da, db) = True, drawn_from
    cos_theta = _dot(da, db)
    if not shared:
        cos_theta = abs(cos_theta)
    cos_theta = max(-1.0, min(1.0, cos_theta))
    degrees = math.degrees(math.acos(cos_theta))

    # Angular reads true only when BOTH edges lie in the view plane (design §3.2).
    foreshortened = _linear_foreshortened(da, normal) or _linear_foreshortened(
        db, normal
    )
    return DimensionValue(
        value=degrees,
        unit="deg",
        foreshortened=foreshortened,
        anchor=_anchor_dto(resolved_a, resolved_b),
    )


def _hole_centre(
    sig: EdgeSignature,
    body: BodyShape,
    drawn: Sequence[EdgeSignature],
    naming: BodyNaming | None,
) -> tuple[tuple[float, float, float], ResolvedAnchor]:
    """A hole centre: the CENTRE of a circular edge, through the durable anchor.

    The reference is the circle (its rim), resolved exactly as a diameter dimension
    resolves its circle — all four anchor tiers and the name guard — so the centre
    follows the hole through an edit that moves or resizes it. The point is the
    exact B-rep circle's centre, never a value derived from the stored signature."""
    resolved = resolve_anchor_edge(body, sig, drawn, naming, "line")
    if resolved.edge.geom_type != GeomType.CIRCLE:
        raise DimensionTypeError(
            "A hole-centre dimension needs a circular edge, but the referenced edge "
            f"is {resolved.edge.geom_type}. Re-pick the hole's centre mark."
        )
    centre = resolved.edge.arc_center
    return (float(centre.X), float(centre.Y), float(centre.Z)), resolved


def _measure_centre(
    source: EdgeToCentreMeasurement | CentreToCentreMeasurement,
    body: BodyShape,
    view: ViewProjection,
    drawn: Sequence[EdgeSignature],
    naming: BodyNaming | None,
    frame: ViewDirection | None = None,
) -> DimensionValue:
    """A hole-centre distance, measured IN THE VIEW PLANE (QA-DRAWING-CENTRE-MARKS).

    Both points are projected onto the view's own frame — the exact
    (normal, x, y) triple the HLR projector draws with — and measured there:

    * ``edge_to_centre``: the perpendicular distance from the centre to the edge's
      projected line (Fusion's line-to-point dimension);
    * ``centre_to_centre``: the in-plane distance, or its x / y component for a
      ``horizontal`` / ``vertical`` orientation.

    In-plane is the only well-defined value: a through hole's two rims project to the
    same centre, and a user picking the centre mark cannot choose between them. For
    the front/top/right views the frame axes are model axes, so the value is a true
    model length; an iso view is drawn foreshortened and is flagged so (design §3.2).
    """
    if view == "flat_pattern" or (view == "section" and frame is None):
        raise DimensionNotPlaceableError(
            "Hole-centre dimensions are measured in a standard view (front, top, "
            "right or iso); this view has no fixed projection frame yet. Re-pick "
            "the centre in a standard view."
        )
    direction_of_view = frame or _as_direction(view)

    def flat(p: tuple[float, float, float]) -> tuple[float, float]:
        return _flat(p, direction_of_view)

    foreshortened = view == "iso"
    if isinstance(source, CentreToCentreMeasurement):
        a, anchor_a = _hole_centre(source.a, body, drawn, naming)
        b, anchor_b = _hole_centre(source.b, body, drawn, naming)
        (ax, ay), (bx, by) = flat(a), flat(b)
        if source.orientation == "horizontal":
            value = abs(bx - ax)
        elif source.orientation == "vertical":
            value = abs(by - ay)
        else:
            value = math.hypot(bx - ax, by - ay)
        return DimensionValue(
            value=value,
            unit="mm",
            foreshortened=foreshortened,
            anchor=_anchor_dto(anchor_a, anchor_b),
        )

    line = resolve_anchor_edge(body, source.edge, naming=naming, need="line")
    if line.edge.geom_type != GeomType.LINE:
        raise DimensionTypeError(
            "An edge-to-centre dimension measures from a straight edge, but the "
            f"referenced edge is {line.edge.geom_type}. Re-pick a straight edge."
        )
    centre, anchor_c = _hole_centre(source.centre, body, drawn, naming)
    p0 = flat(_t3(line.signature.end_a))
    p1 = flat(_t3(line.signature.end_b))
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    length = math.hypot(dx, dy)
    if length <= _VERTEX_TOL_MM:
        raise DimensionNotPlaceableError(
            "An edge-to-centre dimension measures square to the edge as this view "
            "draws it, but this view sees the edge end-on, as a point. Re-pick the "
            "edge in a view that shows its length."
        )
    c = flat(centre)
    value = abs((c[0] - p0[0]) * dy - (c[1] - p0[1]) * dx) / length
    # The edge itself tilted out of the view plane draws shorter than it is, and
    # the distance square to its drawn line is then not a model distance.
    normal = view_normal(direction_of_view)
    tilted = _linear_foreshortened(_line_direction(line.signature), normal)
    return DimensionValue(
        value=value,
        unit="mm",
        foreshortened=foreshortened or tilted,
        anchor=_anchor_dto(line, anchor_c),
    )


def _t3(p: Vec3) -> tuple[float, float, float]:
    return (p.x, p.y, p.z)


def _flat(p: tuple[float, float, float], frame: ViewDirection) -> tuple[float, float]:
    """A model point in the plane *frame* draws (mm, unscaled)."""
    _, x_dir, y_dir = view_frame_axes(frame)
    return _dot(p, x_dir), _dot(p, y_dir)


def _from_crossing(
    sig_a: EdgeSignature, sig_b: EdgeSignature, normal: tuple[float, float, float]
) -> tuple[tuple[float, float, float], tuple[float, float, float]] | None:
    """Two edges' directions from where their lines cross, as the view square to
    *normal* draws them, each towards the middle of its own edge. ``None`` when an edge
    leans out of the view, the two are parallel, or one is centred on the crossing."""
    da, db = _line_direction(sig_a), _line_direction(sig_b)
    if _linear_foreshortened(da, normal) or _linear_foreshortened(db, normal):
        return None
    turn = _dot(_cross(da, db), normal)
    if abs(turn) <= _PARALLEL_SIN_TOL:
        return None
    offset = _sub(sig_b.end_a, sig_a.end_a)
    ta = _dot(_cross(offset, db), normal) / turn
    tb = _dot(_cross(offset, da), normal) / turn
    out: list[tuple[float, float, float]] = []
    for sig, direction, crossing in ((sig_a, da, ta), (sig_b, db, tb)):
        length = _dist(sig.end_a, sig.end_b)
        if abs(crossing - length / 2.0) <= _VERTEX_TOL_MM:
            return None
        sense = 1.0 if crossing < length / 2.0 else -1.0
        out.append((sense * direction[0], sense * direction[1], sense * direction[2]))
    return out[0], out[1]


def _oriented_directions(
    sig_a: EdgeSignature, sig_b: EdgeSignature
) -> tuple[bool, tuple[float, float, float], tuple[float, float, float]]:
    """Directions for the two angular edges, oriented away from a shared vertex.

    Returns ``(shared, dir_a, dir_b)``. When the edges share an endpoint (within
    ``_VERTEX_TOL_MM``) both directions point away from it → the true vee angle;
    otherwise ``shared`` is ``False`` and directions are the canonical
    ``end_a→end_b`` (the caller takes the undirected acute angle)."""
    ends_a = (sig_a.end_a, sig_a.end_b)
    ends_b = (sig_b.end_a, sig_b.end_b)
    for i, va in enumerate(ends_a):
        for j, vb in enumerate(ends_b):
            if _dist(va, vb) <= _VERTEX_TOL_MM:
                other_a = ends_a[1 - i]
                other_b = ends_b[1 - j]
                return True, _unit(_sub(other_a, va)), _unit(_sub(other_b, vb))
    return False, _line_direction(sig_a), _line_direction(sig_b)


def measure_dimension(
    body: BodyShape,
    dimension: DimensionParams,
    view: ViewProjection,
    drawn: Sequence[EdgeSignature] = (),
    naming: BodyNaming | None = None,
    frame: ViewDirection | None = None,
    holes: HoleFeatures | None = None,
) -> DimensionValue:
    """Measure *dimension* against *body* in *view* — model-true (design §3.1).

    *frame* is the frame the view is actually drawn in when the projection
    literal does not say (a section looks along its cut, DRAWINGS-DRAFTER);
    horizontal / vertical / in-plane values are taken in it.

    Resolves the dimension's model-edge signature(s) against *body* and measures
    the value off the EXACT 3D B-rep (never the projected 2D). *view* supplies the
    projection normal for the §3.2 foreshortening flag ONLY — it never changes the
    value.

    *drawn* is the set of model-edge signatures THIS VIEW projects (the ``source_edge``
    of its projected edges). It is used by one thing only: the tier-3 re-anchor for a
    circle whose face TRANSLATED (a thickness edit moves a bore's rim along its own
    axis, QA-3), where the invariant alone cannot separate the two congruent rims of a
    through hole and the set the user could have PICKED from breaks the tie honestly
    (:func:`geometry.drawings.anchor.resolve_anchor_edge`). Omitting it (a unit test,
    an older caller) keeps the pre-QA-3 behaviour exactly. It never affects a measured
    VALUE — the value is always taken off the 3-D edge that resolved.

    *naming* (the part's face names + pick-side edge signatures,
    :func:`geometry.drawings.anchor.body_naming`) enables the persistent-naming tier
    (QA-DRAWING-DIMS-DURABLE): a reference whose edge a resize CARRIED elsewhere
    follows it through the kernel's durable resolver, exactly as an assembly joint
    does. Omitting it keeps the three geometric tiers only.

    Raises:

        SubshapeUnresolvedError: a ref no longer matches any edge (design §3.3).
        SubshapeAmbiguousError: a ref matches a congruent twin (refuse to guess).
        DimensionTypeError: a ref resolved to the wrong edge kind (design §3.1).
        DimensionNotParallelError: an ``edge_to_edge`` pair is not parallel, so no
            perpendicular distance exists (FB-10) — refuse rather than stamp a
            plausible, unusable number.
    """
    normal = view_normal(frame or _as_direction(view))
    if isinstance(dimension, LinearDimensionParams):
        return _measure_linear(dimension, body, view, drawn, naming, frame)
    if isinstance(dimension, DiameterDimensionParams):
        return _measure_diameter(dimension, body, normal, drawn, naming)
    if isinstance(dimension, RadiusDimensionParams):
        return _measure_radius(dimension, body, normal, drawn, naming)
    if isinstance(dimension, HoleCalloutDimensionParams):
        resolved = resolve_anchor_edge(body, dimension.edge, drawn, naming, "line")
        _require_circle(resolved.edge, "hole callout")
        rim = resolved.edge
        if resolved.cut is not None:
            # A hole seen as a cut circle is read off the whole part's own rim.
            whole = source_rim(body, resolved.cut)
            if whole is None:
                raise DimensionTypeError(
                    "This section circle is not on a straight hole, so there is no "
                    "hole to call out. Use a diameter dimension."
                )
            rim = whole
        try:
            hole = measure_hole(
                body,
                rim,
                None if naming is None else naming.described_names,
                holes,
            )
        except NotAHoleError as exc:
            raise DimensionTypeError(str(exc)) from exc
        return DimensionValue(
            value=hole.diameter_mm,
            unit="mm",
            foreshortened=_circle_foreshortened(resolved.edge, normal),
            anchor=_anchor_dto(resolved),
            hole=hole,
        )
    assert isinstance(dimension, AngularDimensionParams)
    return _measure_angular(dimension, body, normal, naming)


def _as_direction(view: ViewProjection) -> ViewDirection:
    """The boundary ``ViewProjection`` literal is value-identical to the kernel
    ``ViewDirection`` for the four standard directions; this narrows the type
    without a map. ``flat_pattern`` (sheet-metal.md §7) has NO HLR projection
    direction — measuring a dimension against a flat-pattern view is out of v1 scope
    (dimensions attach to standard views); it falls back to the ``top`` normal purely
    as the §3.2 foreshortening reference, and the measured value stays model-true
    regardless (design §3.1)."""
    if view in ("front", "top", "right", "iso"):
        return view
    # A house elevation measures in its wall's frame; the plan, a materials
    # schedule, a flat pattern and a section in the top frame (HOUSE-DRAWINGS).
    return ELEVATION_DIRECTIONS.get(view, "top")


def measure_dimension_dto(
    body: BodyShape,
    dimension: DimensionParams,
    view: ViewProjection,
    drawn: Sequence[EdgeSignature] = (),
    naming: BodyNaming | None = None,
    frame: ViewDirection | None = None,
    holes: HoleFeatures | None = None,
) -> MeasuredDimension:
    """:func:`measure_dimension` with the typed errors folded onto the neutral
    :class:`MeasuredDimension` error channel (design §3.3/§5) — never a raise for a
    resolution outcome, so a bad ref is an honest per-dimension error, not a 500.

    *drawn* (the signatures of the model edges this view projects) is threaded through
    to the tier-3 circle re-anchor — see :func:`measure_dimension`."""
    try:
        measured = measure_dimension(body, dimension, view, drawn, naming, frame, holes)
    except SubshapeUnresolvedError as exc:
        return MeasuredDimension(
            error=FeatureError(code="subshape_unresolved", message=str(exc))
        )
    except SubshapeAmbiguousError as exc:
        return MeasuredDimension(
            error=FeatureError(code="subshape_ambiguous", message=str(exc))
        )
    except DimensionTypeError as exc:
        return MeasuredDimension(
            error=FeatureError(code="dimension_wrong_type", message=str(exc))
        )
    except DimensionNotParallelError as exc:
        return MeasuredDimension(
            error=FeatureError(code="dimension_not_parallel", message=str(exc))
        )
    except DimensionNotPlaceableError as exc:
        return MeasuredDimension(
            error=FeatureError(code="dimension_not_placeable", message=str(exc))
        )
    except HoleNotReadableError as exc:
        return MeasuredDimension(
            error=FeatureError(code="hole_not_readable", message=str(exc))
        )
    return MeasuredDimension(
        value=measured.value,
        unit=measured.unit,
        foreshortened=measured.foreshortened,
        anchor=measured.anchor,
        hole=measured.hole,
    )
