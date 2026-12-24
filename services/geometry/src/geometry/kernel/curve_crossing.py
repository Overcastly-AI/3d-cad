"""Where a sketch outline crosses itself, for the message of a failed build.

Exact 2D curve/curve intersection (``Geom2dAPI_InterCurveCurve``) on the curves
the profile is built from, so a tangent arc or a shared corner is never reported
as a crossing. Only curves of the SAME connected outline are compared: a cut may
hold separate outlines that overlap, and that is allowed.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false

import math
from collections.abc import Sequence
from itertools import combinations

from build123d import Edge, Plane
from loft_wire.sketch import SketchEntity
from OCP.BRep import BRep_Tool
from OCP.Geom2d import Geom2d_Curve, Geom2d_TrimmedCurve
from OCP.Geom2dAPI import Geom2dAPI_InterCurveCurve
from OCP.GeomAPI import GeomAPI
from OCP.gp import gp_Pln

from geometry.kernel.extrude import entity_edges

_Point = tuple[float, float]

#: Ends this close (mm) are one corner; it also keeps a corner that was drawn a
#: hair past its neighbour from reading as a crossing.
_JOIN_MM = 1e-3

#: Work bound. Past it nothing is claimed.
_MAX_CURVES = 400


class _Curve:
    """One curve of the sketch in its own plane, with its ends."""

    def __init__(self, edge: Edge) -> None:
        curve = BRep_Tool.Curve_s(edge.wrapped, 0.0, 0.0)
        adaptor = edge.geom_adaptor()
        first, last = adaptor.FirstParameter(), adaptor.LastParameter()
        flat = GeomAPI.To2d_s(curve, gp_Pln())
        self.closed = edge.is_closed
        self.curve: Geom2d_Curve = (
            flat if self.closed else Geom2d_TrimmedCurve(flat, first, last)
        )
        seam = [edge.position_at(0), edge.position_at(1)]
        self.seam: list[_Point] = [(end.X, end.Y) for end in seam]
        #: Where a neighbour can join it; a closed curve has none.
        self.ends: list[_Point] = [] if self.closed else self.seam
        box = edge.bounding_box()
        self.box = (box.min.X, box.min.Y, box.max.X, box.max.Y)

    def meets_box(self, other: "_Curve") -> bool:
        a, b = self.box, other.box
        return (
            a[0] <= b[2] + _JOIN_MM
            and b[0] <= a[2] + _JOIN_MM
            and a[1] <= b[3] + _JOIN_MM
            and b[1] <= a[3] + _JOIN_MM
        )


def crossing_point(entities: Sequence[SketchEntity]) -> _Point | None:
    """The first point, in sketch coordinates, where one outline of *entities*
    crosses or touches itself away from its corners; ``None`` when none is found
    or the sketch is over the work bound."""
    if len(entities) > _MAX_CURVES:
        return None
    curves = [
        _Curve(edge) for entity in entities for edge in entity_edges(Plane.XY, entity)
    ]
    outline = _outlines(curves)
    for curve in curves:
        met = Geom2dAPI_InterCurveCurve(curve.curve)
        if at := _first_off_corner(met, curve.seam):
            return at
    for (i, one), (j, other) in combinations(enumerate(curves), 2):
        if outline[i] != outline[j] or not one.meets_box(other):
            continue
        met = Geom2dAPI_InterCurveCurve(one.curve, other.curve)
        if at := _first_off_corner(met, one.ends, other.ends):
            return at
    return None


def _outlines(curves: Sequence[_Curve]) -> list[int]:
    """The connected outline each curve belongs to (joined at shared ends)."""
    group = list(range(len(curves)))
    for (i, one), (j, other) in combinations(enumerate(curves), 2):
        if group[i] != group[j] and any(
            _near(p, q) for p in one.ends for q in other.ends
        ):
            old, new = group[j], group[i]
            group = [new if g == old else g for g in group]
    return group


def _first_off_corner(
    met: Geom2dAPI_InterCurveCurve, *corners: list[_Point]
) -> _Point | None:
    """The first intersection that is not a corner shared by every curve, *corners*
    being the ends of each."""
    for index in range(1, met.NbPoints() + 1):
        point = met.Point(index)
        at = (point.X(), point.Y())
        if not all(any(_near(at, end) for end in ends) for ends in corners):
            return at
    return None


def _near(a: _Point, b: _Point) -> bool:
    return math.dist(a, b) <= _JOIN_MM
