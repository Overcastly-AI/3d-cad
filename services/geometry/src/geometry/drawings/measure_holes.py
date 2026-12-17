"""Hole callouts: measure a hole's diameter, depth / THRU and count off the body.

DRAWINGS-DRAFTER (benchmark 2026-12 item 8: "no hole callouts"). A callout is
what SolidWorks' Hole Callout, Fusion's hole note and Onshape's hole callout
stamp beside a hole: ``4X Ø9 THRU``. The user picks one RIM of the hole; this
module finds the bore the rim bounds and reads three facts off the current
body, so the callout updates after any model edit:

* **The bore.** The concave cylindrical faces of the body on the rim's axis
  line with the rim's radius that TOUCH end to end (a bore split by a seam or
  by a boss it runs through is still one bore; two blind holes drilled toward
  each other from opposite faces are two). Its length along the axis is the
  depth.
* **THRU.** Read off the faces that close each end of the bore: an end is
  closed when a face meeting the bore's wall there reaches the axis (a flat
  bottom, a drill point's cone, a ball end). A bore open at both ends is THRU;
  otherwise it is blind and the callout states the cylinder's depth (to the
  shoulder of a drill point, as SolidWorks and Fusion call it out). A probe
  point past the end was wrong for a drill point: it sat in the cone's empty
  tip and called a blind hole THRU.
* **The count.** The number of distinct bores in the body with the same
  diameter, a parallel axis and the same depth and THRU-ness: the ``4X``. This
  is the SolidWorks rule (identical holes from any feature are counted); a
  pattern that differs in depth is a different callout.

A circle that bounds no concave cylinder (a boss, a fillet's rim, a sketch arc
edge) is the typed ``dimension_wrong_type``: a callout on a boss would be a wrong
instruction to a machinist.
"""

# The OCP wheel ships no type stubs; scope the relaxation to this file.
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false

from __future__ import annotations

import math
from dataclasses import dataclass

from build123d import Edge, Face, GeomType, Vector
from loft_wire.drawings import HoleCallout
from OCP.BRepAdaptor import BRepAdaptor_Surface

from geometry.kernel.types import BodyShape

#: Two bores are the same size / on the same line within this (mm) — the kernel
#: linear tolerance twin used by the drawing anchors.
_SAME_MM = 1e-6
#: Two axes are parallel when the sine of the angle between them is under this.
_PARALLEL_SIN = 1e-7
#: Two coaxial wall faces belong to one bore when their axial spans meet within
#: this (mm); the linear tolerance of the boolean that split them.
_TOUCH_MM = 1e-4
#: A face closing an end reaches the axis within this (mm).
_ON_AXIS_MM = 1e-4

_V = tuple[float, float, float]


class NotAHoleError(ValueError):
    """The picked circle bounds no concave cylinder, so there is no hole to call out."""


@dataclass(frozen=True)
class _Bore:
    origin: _V  # a point on the axis
    direction: _V  # unit axis
    radius: float
    t_min: float  # axial extent, measured from `origin` along `direction`
    t_max: float
    walls: tuple[Face, ...] = ()


def _sub(a: _V, b: _V) -> _V:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _dot(a: _V, b: _V) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(a: _V, b: _V) -> _V:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def _at(o: _V, d: _V, t: float) -> _V:
    return (o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t)


def _cylinder(face: Face) -> tuple[_V, _V, float] | None:
    """The axis (origin, unit direction) and radius of a cylindrical face."""
    if face.geom_type != GeomType.CYLINDER:
        return None
    cyl = BRepAdaptor_Surface(face.wrapped).Cylinder()
    loc = cyl.Axis().Location()
    d = cyl.Axis().Direction()
    return (loc.X(), loc.Y(), loc.Z()), (d.X(), d.Y(), d.Z()), cyl.Radius()


def _is_concave(face: Face, origin: _V, direction: _V) -> bool:
    """A hole's wall faces its own axis: the outward normal points at the axis."""
    p = face.center()
    pt: _V = (p.X, p.Y, p.Z)
    n = face.normal_at(face.center())
    foot = _at(origin, direction, _dot(_sub(pt, origin), direction))
    return _dot((n.X, n.Y, n.Z), _sub(foot, pt)) > 0.0


def _same_line(o1: _V, d1: _V, o2: _V, d2: _V) -> bool:
    c = _cross(d1, d2)
    if math.sqrt(_dot(c, c)) > _PARALLEL_SIN:
        return False
    w = _sub(o2, o1)
    off = _cross(w, d1)
    return math.sqrt(_dot(off, off)) <= _SAME_MM


def _bores(body: BodyShape) -> list[_Bore]:
    """Every distinct bore of the body: concave cylinders of one radius on one axis
    line whose axial spans touch (a seam or a fused boss splits a wall, never a gap)."""
    walls: list[_Bore] = []
    for face in body.faces():
        cyl = _cylinder(face)
        if cyl is None:
            continue
        origin, direction, radius = cyl
        if not _is_concave(face, origin, direction):
            continue
        ts = [_dot(_sub((v.X, v.Y, v.Z), origin), direction) for v in face.vertices()]
        if not ts:
            continue
        walls.append(_Bore(origin, direction, radius, min(ts), max(ts), (face,)))
    # Group per axis line and radius, re-expressed on the group's first axis.
    groups: list[list[_Bore]] = []
    for wall in walls:
        for group in groups:
            head = group[0]
            if abs(head.radius - wall.radius) <= _SAME_MM and _same_line(
                head.origin, head.direction, wall.origin, wall.direction
            ):
                shift = _dot(_sub(wall.origin, head.origin), head.direction)
                sense = 1.0 if _dot(wall.direction, head.direction) > 0 else -1.0
                lo, hi = shift + sense * wall.t_min, shift + sense * wall.t_max
                group.append(
                    _Bore(
                        head.origin,
                        head.direction,
                        head.radius,
                        min(lo, hi),
                        max(lo, hi),
                        wall.walls,
                    )
                )
                break
        else:
            groups.append([wall])
    found: list[_Bore] = []
    for group in groups:
        spans = sorted(group, key=lambda w: (w.t_min, w.t_max))
        run = spans[0]
        for wall in spans[1:]:
            if wall.t_min <= run.t_max + _TOUCH_MM:
                run = _Bore(
                    run.origin,
                    run.direction,
                    run.radius,
                    run.t_min,
                    max(run.t_max, wall.t_max),
                    run.walls + wall.walls,
                )
            else:
                found.append(run)
                run = wall
        found.append(run)
    return found


def _neighbours(body: BodyShape, bore: _Bore) -> list[Face]:
    """The body's faces that share an edge with the bore's walls (not walls)."""
    wall_edges = [e for w in bore.walls for e in w.edges()]
    out: list[Face] = []
    for face in body.faces():
        if any(face.is_same(w) for w in bore.walls):
            continue
        if any(e.is_same(w) for e in face.edges() for w in wall_edges):
            out.append(face)
    return out


def _end_closed(neighbours: list[Face], bore: _Bore, t_end: float, out: float) -> bool:
    """Does a face meeting the wall close the end at ``t_end``? It does when it
    reaches the axis between one radius inside the bore and a few radii past the
    end (a flat bottom on it, a drill point's apex beyond it); a through hole's
    exit face is an annulus a full radius off the axis."""
    r = bore.radius
    a = _at(bore.origin, bore.direction, t_end - out * r)
    b = _at(bore.origin, bore.direction, t_end + out * 4.0 * r)
    axis = Edge.make_line(Vector(*a), Vector(*b))
    return any(face.distance_to(axis) <= _ON_AXIS_MM for face in neighbours)


def _thru(body: BodyShape, bore: _Bore) -> bool:
    near = _neighbours(body, bore)
    return not _end_closed(near, bore, bore.t_min, -1.0) and not _end_closed(
        near, bore, bore.t_max, 1.0
    )


def measure_hole(body: BodyShape, rim: Edge) -> HoleCallout:
    """The callout facts of the hole whose rim is ``rim`` (see the module docstring).

    Raises:
        NotAHoleError: the rim bounds no concave cylindrical face.
    """
    if rim.geom_type != GeomType.CIRCLE:
        raise NotAHoleError("A hole callout needs the circular rim of a hole.")
    centre = rim.arc_center
    c: _V = (centre.X, centre.Y, centre.Z)
    radius = float(rim.radius)
    bores = _bores(body)
    mine = next(
        (
            b
            for b in bores
            if abs(b.radius - radius) <= _SAME_MM
            and math.sqrt(
                _dot(
                    _cross(_sub(c, b.origin), b.direction),
                    _cross(_sub(c, b.origin), b.direction),
                )
            )
            <= _SAME_MM
        ),
        None,
    )
    if mine is None:
        raise NotAHoleError(
            "This circle does not bound a hole (no concave cylindrical wall on its "
            "axis); a hole callout needs a hole's rim. Use a diameter dimension for "
            "a boss."
        )
    depth = mine.t_max - mine.t_min
    thru = _thru(body, mine)
    count = 0
    for bore in bores:
        if abs(bore.radius - mine.radius) > _SAME_MM:
            continue
        cr = _cross(bore.direction, mine.direction)
        if math.sqrt(_dot(cr, cr)) > _PARALLEL_SIN:
            continue
        if _thru(body, bore) != thru:
            continue
        if not thru and abs((bore.t_max - bore.t_min) - depth) > _SAME_MM:
            continue
        count += 1
    return HoleCallout(
        count=max(count, 1),
        diameter_mm=2.0 * radius,
        thru=thru,
        depth_mm=None if thru else depth,
    )
