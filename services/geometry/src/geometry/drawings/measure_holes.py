"""Hole callouts: measure a hole's diameter, depth / THRU and count off the body.

DRAWINGS-DRAFTER (benchmark 2026-12 item 8: "no hole callouts"). A callout is
what SolidWorks' Hole Callout, Fusion's hole note and Onshape's hole callout
stamp beside a hole: ``4X Ø9 THRU``. The user picks one RIM of the hole; this
module finds the bore the rim bounds and reads three facts off the current
body, so the callout updates after any model edit:

* **The bore.** Every concave cylindrical face of the body on the rim's axis
  line with the rim's radius (a bore split by a seam or by a boss it runs
  through is still one bore). Its length along the axis is the depth.
* **THRU.** A point on the axis just past each end of the bore is outside the
  material: the drill came out at both ends. Otherwise it is blind and the
  callout states the depth.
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

from build123d import Edge, Face, GeomType
from loft_wire.drawings import HoleCallout
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.BRepClass3d import BRepClass3d_SolidClassifier
from OCP.gp import gp_Pnt
from OCP.TopAbs import TopAbs_IN, TopAbs_ON

from geometry.kernel.types import BodyShape

#: Two bores are the same size / on the same line within this (mm) — the kernel
#: linear tolerance twin used by the drawing anchors.
_SAME_MM = 1e-6
#: Two axes are parallel when the sine of the angle between them is under this.
_PARALLEL_SIN = 1e-7
#: How far past a bore's end (mm) the THRU probe looks for material.
_PROBE_MM = 0.05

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
    """Every distinct bore of the body (concave cylinders merged per axis line)."""
    found: list[_Bore] = []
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
        t_lo, t_hi = min(ts), max(ts)
        for i, bore in enumerate(found):
            if abs(bore.radius - radius) <= _SAME_MM and _same_line(
                bore.origin, bore.direction, origin, direction
            ):
                shift = _dot(_sub(origin, bore.origin), bore.direction)
                sense = 1.0 if _dot(direction, bore.direction) > 0 else -1.0
                lo = shift + sense * t_lo
                hi = shift + sense * t_hi
                found[i] = _Bore(
                    bore.origin,
                    bore.direction,
                    bore.radius,
                    min(bore.t_min, lo, hi),
                    max(bore.t_max, lo, hi),
                )
                break
        else:
            found.append(_Bore(origin, direction, radius, t_lo, t_hi))
    return found


def _in_material(body: BodyShape, p: _V) -> bool:
    for solid in body.solids():
        state = BRepClass3d_SolidClassifier(solid.wrapped, gp_Pnt(*p), _SAME_MM).State()
        if state in (TopAbs_IN, TopAbs_ON):
            return True
    return False


def _thru(body: BodyShape, bore: _Bore) -> bool:
    before = _at(bore.origin, bore.direction, bore.t_min - _PROBE_MM)
    after = _at(bore.origin, bore.direction, bore.t_max + _PROBE_MM)
    return not _in_material(body, before) and not _in_material(body, after)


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
