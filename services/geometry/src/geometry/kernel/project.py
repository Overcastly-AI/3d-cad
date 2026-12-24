"""Project a body edge onto a sketch plane (SKETCH-PROJECT-EDGES).

Fusion 360's Project and SolidWorks' Convert Entities: the edge seen along the
plane normal, in the plane's local (x, y) coordinates. Only the curves a
sketch has an entity for project exactly:

* a **line** projects to a line through its two projected endpoints, unless it
  runs along the normal, where both endpoints land on one point
  (``degenerate``);
* a **circle or arc** whose axis is parallel to the normal projects to a
  circle or arc of the same radius about the projected centre. Its parameter
  runs counter-clockwise about its own axis, so with the axis ANTIPARALLEL to
  the normal it runs clockwise in the sketch, and the ends are swapped to keep
  the sketch's counter-clockwise arc convention. Any other circle projects to
  an ellipse (``unsupported_curve``);
* a curve that lies in a plane seen edge-on projects to a **line** when it runs
  one way along it (a rounded edge from the side);
* any other curve (an ellipse, a tilted circle, a B-spline) projects to a
  FITTED SPLINE: points on the exact projected curve plus its end directions,
  within 1e-7 mm of it (:mod:`geometry.sketch.fitted_spline`). SolidWorks and
  Fusion 360 fit a spline here too. A curve that folds back on itself, or is
  too kinked to fit, is ``unsupported_curve``.

A spline entity follows its edge whatever it becomes: a drafted corner's ellipse
that an edit straightens into an arc is still that curve, within tolerance.

The entity kind is the caller's: an edge that now projects to a different kind
than a line, arc or circle entity holds (a line that became an arc, an arc that
closed into a circle) is ``kind_changed``. Every failure is a reason, never an
exception: a projection that cannot follow its edge is sick, and the sketch
keeps its last good coordinates (Fusion's behaviour).
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false

import itertools
import math
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from build123d import Edge, GeomType, Plane, Vector
from OCP.BRepAdaptor import BRepAdaptor_Curve
from OCP.gp import gp_Pnt, gp_Vec

from geometry.kernel.edges import canonical_endpoints
from geometry.sketch.fitted_spline import FIT_TOL_MM, fit_curve

#: The entity kinds a body edge can project to.
ProjectedKind = Literal["line", "arc", "circle", "spline"]

#: Why an edge cannot be projected (the kernel half of the wire's
#: ``SketchProjectionReason``; ``unresolved``/``ambiguous``/``no_body`` are the
#: resolver's and the evaluator's).
ProjectionFailure = Literal["unsupported_curve", "degenerate", "kind_changed"]

#: Two projected points closer than this are one point: the subshape linear
#: tolerance (the edge signature's endpoint tolerance, docs/GEOMETRY-QA.md).
_POINT_TOL_MM = 1e-6

#: A circle's axis counts as parallel to the plane normal when the sine of the
#: angle between them is at most this: the kernel's edge direction tolerance
#: (``geometry.kernel.edges._EDGE_DIRECTION_TOLERANCE``). A tilt any larger
#: makes the projection an ellipse the sketch cannot hold exactly.
_AXIS_TOL = 1e-7

#: A circle edge whose parameter span is a full turn to within this is a whole
#: circle: OCCT stores a full circle as exactly [0, 2 pi].
_CLOSED_TOL_RAD = 1e-9

_P2 = tuple[float, float]


@dataclass(frozen=True)
class ProjectedLine:
    """A line's projection. ``a``/``b`` are the edge's CANONICAL ends
    (``end_a``/``end_b`` of its signature), so the caller can keep each end in
    its entity slot; ``a_3d``/``b_3d`` are the same ends in world space."""

    a: _P2
    b: _P2
    a_3d: tuple[float, float, float]
    b_3d: tuple[float, float, float]


@dataclass(frozen=True)
class ProjectedArc:
    """An arc's projection, counter-clockwise from ``start`` to ``end``."""

    center: _P2
    start: _P2
    end: _P2


@dataclass(frozen=True)
class ProjectedCircle:
    center: _P2
    radius: float


@dataclass(frozen=True)
class ProjectedSpline:
    """Any other curve's projection, fitted. It turns counter-clockwise from
    first to last point, as a sketch arc does, so its ends keep their names
    across a rebuild."""

    points: list[_P2]
    tangents: tuple[_P2, _P2]


Projected = ProjectedLine | ProjectedArc | ProjectedCircle | ProjectedSpline

#: How finely a projected curve is sampled to tell a straight or a folded one.
_SHAPE_SAMPLES = 64


def _local(plane: Plane, point: Vector) -> _P2:
    local = plane.to_local_coords(point)
    return (float(local.X), float(local.Y))


def plane_point(plane: Plane, point: tuple[float, float, float]) -> _P2:
    """A world point seen along *plane*'s normal, in its local (x, y)."""
    return _local(plane, Vector(*point))


def _xyz(point: Vector) -> tuple[float, float, float]:
    return (float(point.X), float(point.Y), float(point.Z))


def _project_line(edge: Edge, plane: Plane) -> ProjectedLine | ProjectionFailure:
    end_a, end_b = canonical_endpoints(edge)
    a, b = _local(plane, end_a), _local(plane, end_b)
    if math.dist(a, b) <= _POINT_TOL_MM:
        return "degenerate"
    return ProjectedLine(a=a, b=b, a_3d=_xyz(end_a), b_3d=_xyz(end_b))


def _project_circle(
    edge: Edge, plane: Plane
) -> ProjectedArc | ProjectedCircle | ProjectionFailure:
    adaptor = BRepAdaptor_Curve(edge.wrapped)
    circle = adaptor.Circle()
    axis = circle.Axis().Direction()
    normal = plane.z_dir
    dot = axis.X() * normal.X + axis.Y() * normal.Y + axis.Z() * normal.Z
    if math.sqrt(max(0.0, 1.0 - dot * dot)) > _AXIS_TOL:
        return "unsupported_curve"
    location = circle.Location()
    center = _local(plane, Vector(location.X(), location.Y(), location.Z()))
    first, last = adaptor.FirstParameter(), adaptor.LastParameter()
    if last - first >= 2.0 * math.pi - _CLOSED_TOL_RAD:
        return ProjectedCircle(center=center, radius=float(circle.Radius()))
    p_first, p_last = adaptor.Value(first), adaptor.Value(last)
    start = _local(plane, Vector(p_first.X(), p_first.Y(), p_first.Z()))
    end = _local(plane, Vector(p_last.X(), p_last.Y(), p_last.Z()))
    if dot < 0.0:
        start, end = end, start
    return ProjectedArc(center=center, start=start, end=end)


def _seen_curve(edge: Edge, plane: Plane) -> Callable[[float], tuple[_P2, _P2]]:
    """*edge* over ``t`` in [0, 1] as *plane* sees it: point and derivative."""
    adaptor = BRepAdaptor_Curve(edge.wrapped)
    first, last = adaptor.FirstParameter(), adaptor.LastParameter()
    span = last - first
    x, y, o = (tuple(v) for v in (plane.x_dir, plane.y_dir, plane.origin))

    def at(t: float) -> tuple[_P2, _P2]:
        point, tangent = gp_Pnt(), gp_Vec()
        adaptor.D1(first + t * span, point, tangent)
        p = (point.X() - o[0], point.Y() - o[1], point.Z() - o[2])
        d = (tangent.X() * span, tangent.Y() * span, tangent.Z() * span)
        return (math.sumprod(p, x), math.sumprod(p, y)), (
            math.sumprod(d, x),
            math.sumprod(d, y),
        )

    return at


def _project_straight(edge: Edge, plane: Plane) -> ProjectedLine | None:
    """*edge* as a line when, seen from *plane*, it runs straight and one way;
    ``None`` when it does not (or runs along the normal)."""
    line = _project_line(edge, plane)
    if isinstance(line, str):
        return None
    curve = _seen_curve(edge, plane)
    points = [curve(i / _SHAPE_SAMPLES)[0] for i in range(_SHAPE_SAMPLES + 1)]
    a, b = points[0], points[-1]
    length = math.dist(a, b)
    ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
    if any(abs((p[1] - a[1]) * ux - (p[0] - a[0]) * uy) > FIT_TOL_MM for p in points):
        return None
    along = [(p[0] - a[0]) * ux + (p[1] - a[1]) * uy for p in points]
    return line if all(q > p for p, q in itertools.pairwise(along)) else None


def _project_spline(edge: Edge, plane: Plane) -> ProjectedSpline | ProjectionFailure:
    curve = _seen_curve(edge, plane)
    samples = [curve(i / _SHAPE_SAMPLES) for i in range(_SHAPE_SAMPLES + 1)]
    points = [p for p, _ in samples]
    if all(math.dist(p, points[0]) <= _POINT_TOL_MM for p in points):
        return "degenerate"
    for (_, d), (_, e) in itertools.pairwise(samples):
        if d[0] * e[0] + d[1] * e[1] <= 0.0:
            return "unsupported_curve"  # it stops, or folds back on itself
    fit = fit_curve(curve)
    if fit is None:
        return "unsupported_curve"
    found, (start, end) = fit
    turn = sum(p[0] * q[1] - q[0] * p[1] for p, q in itertools.pairwise(points))
    a, b = points[0], points[-1]
    turn += b[0] * a[1] - a[0] * b[1]
    # Counter-clockwise; a curve that turns as much either way (an S) runs from
    # its canonical first end, as an edge signature orders them.
    flat = abs(turn) <= _POINT_TOL_MM * math.dist(a, b)
    if (a > b) if flat else turn < 0.0:
        found = found[::-1]
        start, end = (-end[0], -end[1]), (-start[0], -start[1])
    return ProjectedSpline(points=found, tangents=(start, end))


def _kind_of(projected: Projected) -> ProjectedKind:
    if isinstance(projected, ProjectedSpline):
        return "spline"
    if isinstance(projected, ProjectedLine):
        return "line"
    if isinstance(projected, ProjectedArc):
        return "arc"
    return "circle"


def project_edge(
    edge: Edge, plane: Plane, kind: ProjectedKind
) -> Projected | ProjectionFailure:
    """*edge* projected along *plane*'s normal into its local coordinates, as
    an entity of *kind*, or the reason it cannot be.

    The curve is read from the exact B-rep (the adaptor's own circle and
    parameter range), never a tessellation. Deterministic: a pure function of
    the edge and the plane.
    """
    if kind == "spline":
        return _project_spline(edge, plane)
    match edge.geom_type:
        case GeomType.LINE:
            projected = _project_line(edge, plane)
        case GeomType.CIRCLE:
            projected = _project_circle(edge, plane)
        case _:
            projected = "unsupported_curve"
    if projected == "unsupported_curve":
        projected = _project_straight(edge, plane) or projected
    if isinstance(projected, str):
        return projected
    if _kind_of(projected) != kind:
        return "kind_changed"
    return projected
