"""Dimension measurement — resolve a dimension's model refs and MEASURE the true
value FROM THE MODEL (design §3.1/§3.2/§3.3).

A drawing dimension names MODEL geometry with the shipped
:class:`~loft_wire.features.EdgeSignature` (the SAME fingerprint a
``concentric`` mate and a picked-edge fillet use — design §3.3). This module
resolves that ref against the view's evaluated body with the shipped
:func:`geometry.kernel.edges.resolve_edge` (exactly one or an honest error) and
measures the value off the EXACT 3D B-rep, never off a rounded 2D drawing.
``linear``/``diameter``/``radius`` are millimetres, ``angular`` is degrees.

What a size means (DRAW-SECTION-DIM): on an orthographic or section view a distance is
the one the view draws, in its own plane; on an isometric view it is the model's own,
and refused when it does not run along a model axis (see "what a size means in a view"
below). ``foreshortened`` flags a size an isometric view draws shorter than it is, and
a circle seen at an angle.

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
from dataclasses import dataclass, replace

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
    circle_centre,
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


#: How far (mm or degrees) a value may differ from the stored one and be the same.
_SAME_VALUE = 1e-5


def _anchor_dto(
    primary: ResolvedAnchor, secondary: ResolvedAnchor | None = None
) -> DimensionAnchor:
    """The boundary :class:`DimensionAnchor` for one or two resolved refs (§11).

    The reported ``tier`` is the WEAKER of the two (``durable`` if either reference
    had to be re-anchored), so a consumer never reads "exact" for a dimension that
    half-moved. ``changed`` starts as "one of them is a guess" (:func:`_marked`)."""
    found = [primary] if secondary is None else [primary, secondary]
    return DimensionAnchor(
        tier="durable" if any(a.tier == "durable" for a in found) else "exact",
        changed=not all(a.proved for a in found),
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
    sight: ViewDirection,
    drawn: Sequence[EdgeSignature] = (),
    naming: BodyNaming | None = None,
) -> DimensionValue:
    source = params.measurement
    if isinstance(source, EdgeLengthMeasurement):
        resolved = resolve_anchor_edge(body, source.edge, naming=naming)
        value, foreshortened = _length(resolved.signature, sight)
        return DimensionValue(value, "mm", foreshortened, _anchor_dto(resolved))
    if isinstance(source, EdgeToEdgeMeasurement):
        return _measure_edge_to_edge(source, body, sight, naming)
    if isinstance(source, EdgeToCentreMeasurement | CentreToCentreMeasurement):
        return _measure_centre(source, body, sight, drawn, naming)
    assert isinstance(source, PointToPointMeasurement)
    a, anchor_a = _endpoint(source.a, body, naming)
    b, anchor_b = _endpoint(source.b, body, naming)
    value, foreshortened = _between_points(_t3(a), _t3(b), source.orientation, sight)
    return DimensionValue(value, "mm", foreshortened, _anchor_dto(anchor_a, anchor_b))


def _measure_edge_to_edge(
    source: EdgeToEdgeMeasurement,
    body: BodyShape,
    sight: ViewDirection,
    naming: BodyNaming | None = None,
) -> DimensionValue:
    """The PERPENDICULAR distance between two parallel straight edges (FB-10).

    The wall-thickness measurement. Both refs resolve through the anchor like every
    other dimension; both edges must be STRAIGHT (a curve has no single direction,
    :class:`DimensionTypeError`) and PARALLEL (``|d_a x d_b| <= _PARALLEL_SIN_TOL``,
    else :class:`DimensionNotParallelError`; a zero-length edge has no direction and
    refuses the same way). The value is the distance between the two supporting lines
    as the view draws them (:func:`_between_lines`), wherever along either edge it is
    taken. That independence is what ``point_to_point`` cannot give, because two
    endpoints carry the along-wall offset as well."""
    resolved_a = resolve_anchor_edge(body, source.edge_a, naming=naming, need="line")
    resolved_b = resolve_anchor_edge(body, source.edge_b, naming=naming, need="line")
    _require_line(resolved_a.edge, "the first edge", "An edge-to-edge")
    _require_line(resolved_b.edge, "the second edge", "An edge-to-edge")
    sig_a, sig_b = resolved_a.signature, resolved_b.signature
    da, db = _line_direction(sig_a), _line_direction(sig_b)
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
    value, foreshortened = _between_lines(sig_a, sig_b, sight)
    return DimensionValue(
        value, "mm", foreshortened, _anchor_dto(resolved_a, resolved_b)
    )


# --- what a size means in a view ------------------------------------------------------
#
# A distance on an orthographic or section view is the one the view DRAWS: in its own
# plane, as SolidWorks, Fusion and Onshape measure it. Two edges side by side on the
# sheet can stand at different depths, and the depth between them is no part of the
# size the reader sees.
#
# An isometric view draws no true size, so there a size is the model's: an edge's own
# length, and a distance only when it runs along a model axis, as every size on an
# isometric drawing does. Any other distance would read as something else, so it is
# refused.
#
# These take signatures and points only, so the same code says what a stored reference
# measured when it was picked (:func:`_stored_value`).


def _sight(view: ViewProjection, frame: ViewDirection | None) -> ViewDirection:
    """The frame *view* is drawn in.

    Raises:
        DimensionNotPlaceableError: the view draws no model edge to dimension, or
            could not be built.
    """
    if view == "flat_pattern":
        raise DimensionNotPlaceableError(
            "A flat pattern draws the unfolded blank, not the part's own edges, so "
            "this dimension has nothing to stand on there. Dimension the edge in a "
            "standard view."
        )
    if view == "section" and frame is None:
        raise DimensionNotPlaceableError(
            "This dimension sits on a section view that could not be built. Fix the "
            "section, or re-pick the dimension in a standard view."
        )
    return frame or _as_direction(view)


def _not_shown(what: str) -> DimensionNotPlaceableError:
    return DimensionNotPlaceableError(
        f"This view {what}. Dimension it in a view that shows the distance."
    )


def _axial(vector: tuple[float, float, float]) -> float:
    """The length of a distance on an isometric view: along a model axis only."""
    length = _norm(vector)
    if max(abs(c) for c in vector) < length - _VERTEX_TOL_MM:
        raise _not_shown(
            "is isometric, and this distance does not run along a model axis"
        )
    return length


def _length(sig: EdgeSignature, sight: ViewDirection) -> tuple[float, bool]:
    """An edge's length as the view draws it; a curve's own length."""
    if sig.curve != "line":
        return sig.length_mm, False
    if sight == "iso":
        return sig.length_mm, True
    drawn = math.dist(_flat(_t3(sig.end_a), sight), _flat(_t3(sig.end_b), sight))
    if drawn <= _VERTEX_TOL_MM:
        raise _not_shown("sees the edge end-on, as a point")
    return drawn, False


def _between_points(
    a: tuple[float, float, float],
    b: tuple[float, float, float],
    orientation: str,
    sight: ViewDirection,
) -> tuple[float, bool]:
    if sight == "iso":
        if orientation != "aligned":
            raise _not_shown("is isometric, so its horizontal is no model direction")
        return _axial((b[0] - a[0], b[1] - a[1], b[2] - a[2])), True
    (ax, ay), (bx, by) = _flat(a, sight), _flat(b, sight)
    if orientation == "horizontal":
        return abs(bx - ax), False
    if orientation == "vertical":
        return abs(by - ay), False
    value = math.hypot(bx - ax, by - ay)
    if value <= _VERTEX_TOL_MM < math.dist(a, b):
        raise _not_shown("draws these two points on top of each other")
    return value, False


def _between_lines(
    sig_a: EdgeSignature, sig_b: EdgeSignature, sight: ViewDirection
) -> tuple[float, bool]:
    """Between two parallel lines; the depth between them is not part of it."""
    offset = _sub(sig_b.end_a, sig_a.end_a)
    along = _line_direction(sig_a)
    apart = _norm(_cross(offset, along))
    if sight == "iso":
        reach = _dot(offset, along)
        return (
            _axial(
                (
                    offset[0] - reach * along[0],
                    offset[1] - reach * along[1],
                    offset[2] - reach * along[2],
                )
            ),
            True,
        )
    value = _off_drawn_line(_t3(sig_b.end_a), sig_a, sight)
    if value <= _VERTEX_TOL_MM < apart:
        raise _not_shown("draws these two edges on one line")
    return value, False


def _off_drawn_line(
    point: tuple[float, float, float], line: EdgeSignature, sight: ViewDirection
) -> float:
    """How far *point* is drawn from the line *line* is drawn on."""
    p0, p1 = _flat(_t3(line.end_a), sight), _flat(_t3(line.end_b), sight)
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    length = math.hypot(dx, dy)
    if length <= _VERTEX_TOL_MM:
        raise _not_shown("sees the edge end-on, as a point")
    c = _flat(point, sight)
    return abs((c[0] - p0[0]) * dy - (c[1] - p0[1]) * dx) / length


def _line_to_point(
    line: EdgeSignature, point: tuple[float, float, float], sight: ViewDirection
) -> tuple[float, bool]:
    if sight != "iso":
        return _off_drawn_line(point, line, sight), False
    along = _line_direction(line)
    offset = tuple(p - q for p, q in zip(point, _t3(line.end_a), strict=True))
    reach = _dot((offset[0], offset[1], offset[2]), along)
    return (
        _axial(
            (
                offset[0] - reach * along[0],
                offset[1] - reach * along[1],
                offset[2] - reach * along[2],
            )
        ),
        True,
    )


def _angle(
    sig_a: EdgeSignature, sig_b: EdgeSignature, sight: ViewDirection
) -> tuple[float, bool]:
    """The angle between two straight edges, as the view draws them.

    Edges that meet read the vee between them (0,180). Two that meet only when
    extended (a rounded or sectioned corner) read the angle the sheet draws: from
    their crossing point towards each edge. Otherwise it is the undirected angle
    between the two lines in [0,90] (design §3.1)."""
    normal = view_normal(sight)
    iso = sight == "iso"
    if not iso:
        sig_a, sig_b = _drawn(sig_a, sight), _drawn(sig_b, sight)
        normal = (0.0, 0.0, 1.0)
    shared, da, db = _oriented_directions(sig_a, sig_b)
    if not shared:
        from_crossing = _from_crossing(sig_a, sig_b, normal)
        if from_crossing is not None:
            shared, (da, db) = True, from_crossing
    cos_theta = _dot(da, db)
    if not shared:
        cos_theta = abs(cos_theta)
    return math.degrees(math.acos(max(-1.0, min(1.0, cos_theta)))), iso


def _drawn(sig: EdgeSignature, sight: ViewDirection) -> EdgeSignature:
    """A straight edge as the view draws it, in the view's own plane."""
    (ax, ay), (bx, by) = _flat(_t3(sig.end_a), sight), _flat(_t3(sig.end_b), sight)
    length = math.hypot(bx - ax, by - ay)
    if length <= _VERTEX_TOL_MM:
        raise _not_shown("sees the edge end-on, as a point")
    return sig.model_copy(
        update={
            "end_a": Vec3(x=ax, y=ay, z=0.0),
            "end_b": Vec3(x=bx, y=by, z=0.0),
            "length_mm": length,
        }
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
    sight: ViewDirection,
    naming: BodyNaming | None = None,
) -> DimensionValue:
    resolved_a = resolve_anchor_edge(body, params.edge_a, naming=naming, need="line")
    resolved_b = resolve_anchor_edge(body, params.edge_b, naming=naming, need="line")
    edge_a = resolved_a.edge
    edge_b = resolved_b.edge
    _require_line(edge_a, "the first edge")
    _require_line(edge_b, "the second edge")
    value, foreshortened = _angle(resolved_a.signature, resolved_b.signature, sight)
    return DimensionValue(
        value, "deg", foreshortened, _anchor_dto(resolved_a, resolved_b)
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
    sight: ViewDirection,
    drawn: Sequence[EdgeSignature],
    naming: BodyNaming | None,
) -> DimensionValue:
    """A hole-centre distance (QA-DRAWING-CENTRE-MARKS): square from a straight edge to
    the centre (Fusion's line-to-point dimension), or between two centres.

    In the view plane it is well defined: a through hole's two rims project to the
    same centre, and a user picking the centre mark cannot choose between them."""
    if isinstance(source, CentreToCentreMeasurement):
        a, anchor_a = _hole_centre(source.a, body, drawn, naming)
        b, anchor_b = _hole_centre(source.b, body, drawn, naming)
        value, foreshortened = _between_points(a, b, source.orientation, sight)
        return DimensionValue(
            value, "mm", foreshortened, _anchor_dto(anchor_a, anchor_b)
        )
    line = resolve_anchor_edge(body, source.edge, naming=naming, need="line")
    if line.edge.geom_type != GeomType.LINE:
        raise DimensionTypeError(
            "An edge-to-centre dimension measures from a straight edge, but the "
            f"referenced edge is {line.edge.geom_type}. Re-pick a straight edge."
        )
    centre, anchor_c = _hole_centre(source.centre, body, drawn, naming)
    value, foreshortened = _line_to_point(line.signature, centre, sight)
    return DimensionValue(value, "mm", foreshortened, _anchor_dto(line, anchor_c))


# --- has it changed since it was stored? ----------------------------------------------


def _references(dimension: DimensionParams) -> tuple[EdgeSignature, ...]:
    """The stored signatures *dimension* names, primary first."""
    if isinstance(dimension, AngularDimensionParams):
        return dimension.edge_a, dimension.edge_b
    if not isinstance(dimension, LinearDimensionParams):
        return (dimension.edge,)
    source = dimension.measurement
    if isinstance(source, EdgeLengthMeasurement):
        return (source.edge,)
    if isinstance(source, EdgeToEdgeMeasurement):
        return source.edge_a, source.edge_b
    if isinstance(source, EdgeToCentreMeasurement):
        return source.edge, source.centre
    if isinstance(source, CentreToCentreMeasurement):
        return source.a, source.b
    return source.a.signature, source.b.signature


def _stored_value(dimension: DimensionParams, sight: ViewDirection) -> float | None:
    """What *dimension* read when its references were stored, from the geometry they
    carry; ``None`` when they do not say."""
    refs = _references(dimension)
    if not isinstance(dimension, LinearDimensionParams | AngularDimensionParams):
        edge = refs[0]
        centre = circle_centre(edge) if edge.curve == "circle" else None
        radius = None if centre is None else math.dist(_t3(edge.end_a), centre)
        if radius is None and edge.holders:
            radius = edge.holders[0].radius_mm
        if radius is None:
            return None
        return radius if isinstance(dimension, RadiusDimensionParams) else 2.0 * radius
    if any(ref.holders is None for ref in refs):
        return _legacy_value(dimension, refs, sight)
    if isinstance(dimension, AngularDimensionParams):
        return _angle(refs[0], refs[1], sight)[0]
    source = dimension.measurement
    if isinstance(source, EdgeLengthMeasurement):
        return _length(source.edge, sight)[0]
    if isinstance(source, EdgeToEdgeMeasurement):
        return _between_lines(source.edge_a, source.edge_b, sight)[0]
    if isinstance(source, PointToPointMeasurement):
        a, b = _stored_end(source.a), _stored_end(source.b)
        return _between_points(a, b, source.orientation, sight)[0]
    last = circle_centre(refs[1])
    if last is None:
        return None
    if isinstance(source, EdgeToCentreMeasurement):
        return _line_to_point(source.edge, last, sight)[0]
    first = circle_centre(source.a)
    if first is None:
        return None
    return _between_points(first, last, source.orientation, sight)[0]


def _legacy_value(
    dimension: LinearDimensionParams | AngularDimensionParams,
    refs: Sequence[EdgeSignature],
    sight: ViewDirection,
) -> float | None:
    """What a dimension stored before distances were measured in the view plane
    printed: lengths, angles and aligned distances in 3D, the rest in the plane."""
    if isinstance(dimension, AngularDimensionParams):
        return _angle(refs[0], refs[1], "iso")[0]
    source = dimension.measurement
    if isinstance(source, EdgeLengthMeasurement):
        return source.edge.length_mm
    if isinstance(source, EdgeToEdgeMeasurement):
        offset = _sub(refs[1].end_a, refs[0].end_a)
        return _norm(_cross(offset, _line_direction(refs[0])))
    if isinstance(source, EdgeToCentreMeasurement):
        centre = circle_centre(source.centre)
        return None if centre is None else _off_drawn_line(centre, refs[0], sight)
    if isinstance(source, PointToPointMeasurement):
        a, b = _stored_end(source.a), _stored_end(source.b)
        if source.orientation == "aligned":
            return math.dist(a, b)
    else:
        first, last = circle_centre(source.a), circle_centre(source.b)
        if first is None or last is None:
            return None
        a, b = first, last
    (ax, ay), (bx, by) = _flat(a, sight), _flat(b, sight)
    across = {"horizontal": abs(bx - ax), "vertical": abs(by - ay)}
    return across.get(source.orientation, math.hypot(bx - ax, by - ay))


def _stored_end(ref: DimensionEndpointRef) -> tuple[float, float, float]:
    sig = ref.signature
    return _t3(sig.end_a if ref.endpoint == "end_a" else sig.end_b)


def _marked(
    dimension: DimensionParams, measured: DimensionValue, sight: ViewDirection
) -> DimensionValue:
    """*measured*, marked as changed when a person should look at it: its value is
    not the one its references were stored with, or an edge was found again by where
    it lies alone. An edge that moved and still reads the same is no news."""
    changed = measured.anchor.changed
    if not changed:
        try:
            before = _stored_value(dimension, sight)
        except DimensionNotPlaceableError:
            before = None
        changed = (
            measured.anchor.tier == "durable"
            if before is None
            else abs(before - measured.value) > _SAME_VALUE
        )
    if not changed:
        return measured
    return replace(
        measured, anchor=measured.anchor.model_copy(update={"changed": True})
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
    the value off the EXACT 3D B-rep, as *view* shows it: distances are in its plane.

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
    sight = _sight(view, frame)
    return _marked(
        dimension, _measure(dimension, body, sight, drawn, naming, holes), sight
    )


def _measure(
    dimension: DimensionParams,
    body: BodyShape,
    sight: ViewDirection,
    drawn: Sequence[EdgeSignature],
    naming: BodyNaming | None,
    holes: HoleFeatures | None,
) -> DimensionValue:
    normal = view_normal(sight)
    if isinstance(dimension, LinearDimensionParams):
        return _measure_linear(dimension, body, sight, drawn, naming)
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
        names = None if naming is None else naming.described_names
        if naming is not None and naming.part_of is not None:
            body, names = naming.part_of(rim) or body, None
        try:
            hole = measure_hole(body, rim, names, holes)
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
    return _measure_angular(dimension, body, sight, naming)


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
