"""Slabs with draft for Rib and Web: thin at the line, wider toward the foot.

A web's band, mitre or run-on is a polygon in the sketch whose sides move out
evenly with depth, so its slab is a polyhedron with one flat face per side; an
arc's band is a trapezoid turned about the arc's centre, so its flanks are
cones. Nothing here is lofted or approximated. A rib in the sketch plane is its
straight slab cut to a wedge (:func:`wedge`).

See docs/RESEARCH.md §34 for what the draft means.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false

import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from itertools import pairwise

from build123d import Face, Solid, Vector, Wire
from OCP.BRep import BRep_Builder
from OCP.BRepAlgoAPI import BRepAlgoAPI_Common
from OCP.BRepBuilderAPI import (
    BRepBuilderAPI_MakeEdge,
    BRepBuilderAPI_MakeFace,
    BRepBuilderAPI_MakeVertex,
    BRepBuilderAPI_MakeWire,
)
from OCP.BRepLib import BRepLib
from OCP.BRepPrimAPI import BRepPrimAPI_MakeRevol
from OCP.gp import gp_Ax1, gp_Dir, gp_Pln, gp_Pnt
from OCP.TopoDS import TopoDS, TopoDS_Shape, TopoDS_Shell, TopoDS_Solid, TopoDS_Vertex

from geometry.kernel.boolean_guard import BooleanError
from geometry.kernel.occt_lists import items_of
from geometry.kernel.rib_slabs import Slab

#: The least top thickness (mm) a draft may leave.
THINNEST = 0.01
#: Two corners of a section closer than this (mm) are one: only a corner that
#: comes to a point has any, so this is rounding, not a modelling tolerance.
_SAME = 1e-6


@dataclass(frozen=True)
class ArcSection:
    """An arc band: turned by ``angle`` about ``axis`` through ``centre`` from
    the ray ``out``. ``radii`` gives its left and right radius for a widening."""

    centre: Vector
    axis: Vector
    out: Vector
    angle: float
    radii: Callable[[float], tuple[float, float]]


@dataclass(frozen=True)
class Taper:
    """How a band widens: by ``rate`` on each side per unit of depth.

    ``shape`` is its polygon for a widening (or an arc), ``sides`` the band's
    own outline edge that each side of the polygon comes from, and ``room`` the
    widening beyond which the shape would fold over itself."""

    rate: float
    shape: Callable[[float], list[Vector]] | ArcSection
    sides: list[int]
    room: float = math.inf


@dataclass
class TaperedSolid:
    """A slab's solid with its faces: ``top`` is ``None`` when it is a point,
    ``sides`` by the band's outline edge."""

    solid: TopoDS_Shape
    top: Face | None
    foot: Face
    sides: dict[int, list[Face]] = field(default_factory=dict[int, list[Face]])


def _flat_face(
    loop: Sequence[int],
    points: Sequence[Vector],
    corners: Sequence[TopoDS_Vertex],
    edges: dict[tuple[int, int], TopoDS_Shape],
    middle: Vector,
) -> Face:
    """The planar face around *loop*, facing away from *middle*."""
    at = [points[i] for i in loop]
    normal = Vector()
    for a, b in pairwise(at[1:]):
        normal += (a - at[0]).cross(b - at[0])
    if normal.dot(at[0] - middle) < 0:
        normal, loop = -normal, list(reversed(loop))
    wire = BRepBuilderAPI_MakeWire()
    for a, b in zip(loop, [*loop[1:], loop[0]], strict=True):
        if (a, b) not in edges:
            made = BRepBuilderAPI_MakeEdge(corners[a], corners[b]).Edge()
            edges[(a, b)], edges[(b, a)] = made, made.Reversed()
        wire.Add(TopoDS.Edge_s(edges[(a, b)]))
    flat = gp_Pln(gp_Pnt(*at[0]), gp_Dir(*normal.normalized()))
    return Face(BRepBuilderAPI_MakeFace(flat, wire.Wire(), True).Face())


def _numbered(corners: Sequence[Vector], points: list[Vector]) -> list[int]:
    """Each corner's place in *points*, which gains the ones it lacks."""
    out: list[int] = []
    for corner in corners:
        for index, at in enumerate(points):
            if (at - corner).length <= _SAME:
                out.append(index)
                break
        else:
            out.append(len(points))
            points.append(corner)
    return out


def is_sliver(taper: Taper, depth: float) -> bool:
    """Whether the shape is too thin to be a solid even at its foot: the corner
    of two lines that hardly turn, with hardly any draft."""
    if isinstance(taper.shape, ArcSection):
        return False
    return len(set(_numbered(taper.shape(taper.rate * depth), []))) < 3


def polyhedron(top: Sequence[Vector], foot: Sequence[Vector]) -> TaperedSolid:
    """The convex solid between two level polygons with matching corners, whose
    sides are flat. Corners of *top* may coincide, down to a single point."""
    points: list[Vector] = []
    high, low = _numbered(top, points), _numbered(foot, points)
    middle = sum(points, Vector()) * (1.0 / len(points))
    corners = [BRepBuilderAPI_MakeVertex(gp_Pnt(*p)).Vertex() for p in points]
    edges: dict[tuple[int, int], TopoDS_Shape] = {}

    def face(loop: Sequence[int]) -> Face | None:
        distinct = list(dict.fromkeys(loop))
        if len(distinct) < 3:
            return None
        return _flat_face(distinct, points, corners, edges, middle)

    lid, floor = face(high), face(low)
    assert floor is not None
    sides: dict[int, list[Face]] = {}
    count = len(high)
    for i in range(count):
        j = (i + 1) % count
        side = face([high[i], high[j], low[j], low[i]])
        sides[i] = [] if side is None else [side]
    shell = TopoDS_Shell()
    builder = BRep_Builder()
    builder.MakeShell(shell)
    for part in [lid, floor, *(f for held in sides.values() for f in held)]:
        if part is not None:
            builder.Add(shell, part.wrapped)
    shell.Closed(True)
    solid = TopoDS_Solid()
    builder.MakeSolid(solid)
    builder.Add(solid, shell)
    BRepLib.OrientClosedSolid_s(solid)
    return TaperedSolid(solid, lid, floor, sides)


def _turned(arc: ArcSection, extra: float, sweep: Vector) -> TaperedSolid:
    """The trapezoid between an arc band's top and foot, turned along the arc."""
    (a, b), (c, d) = arc.radii(0.0), arc.radii(extra)
    foot = arc.centre + sweep
    points = [
        arc.centre + arc.out * a,
        arc.centre + arc.out * b,
        foot + arc.out * d,
        foot + arc.out * c,
    ]
    edges = [
        BRepBuilderAPI_MakeEdge(gp_Pnt(*p), gp_Pnt(*q)).Edge()
        for p, q in zip(points, [*points[1:], points[0]], strict=True)
    ]
    wire = BRepBuilderAPI_MakeWire(*edges)
    section = BRepBuilderAPI_MakeFace(wire.Wire(), True).Face()
    own = Wire(wire.Wire()).edges()
    axis = gp_Ax1(gp_Pnt(*arc.centre), gp_Dir(*arc.axis))
    maker = BRepPrimAPI_MakeRevol(section, axis, arc.angle)

    def swept(index: int) -> Face:
        middle = (points[index] + points[(index + 1) % 4]) * 0.5
        edge = min(own, key=lambda e: (e.position_at(0.5) - middle).length)
        return Face(TopoDS.Face_s(maker.Generated(edge.wrapped).First()))

    solid = Solid(TopoDS.Solid_s(maker.Shape())).wrapped
    BRepLib.OrientClosedSolid_s(solid)
    return TaperedSolid(
        solid,
        swept(0),
        swept(2),
        {
            0: [swept(3)],
            1: [swept(1)],
            2: [Face(TopoDS.Face_s(maker.FirstShape()))],
            3: [Face(TopoDS.Face_s(maker.LastShape()))],
        },
    )


def tapered(taper: Taper, sweep: Vector) -> TaperedSolid:
    """The slab *taper* describes, *sweep* deep."""
    extra = taper.rate * sweep.length
    if isinstance(taper.shape, ArcSection):
        return _turned(taper.shape, extra, sweep)
    made = polyhedron(taper.shape(0.0), [p + sweep for p in taper.shape(extra)])
    sides: dict[int, list[Face]] = {}
    for index, faces in made.sides.items():
        sides.setdefault(taper.sides[index], []).extend(faces)
    return TaperedSolid(made.solid, made.top, made.foot, sides)


@dataclass(frozen=True)
class Wedge:
    """The space a drafted rib may fill: ``cap`` is where it would have no
    thickness left."""

    solid: TopoDS_Shape
    cap: Face | None
    back: Face
    front: Face


def wedge(
    origin: Vector,
    frame: tuple[Vector, Vector, Vector],
    span: tuple[float, float],
    levels: tuple[float, float],
    widths: tuple[float, float],
    rate: float,
) -> Wedge:
    """All within ``widths`` (toward +across, toward -across) at *origin*'s
    level and *rate* more a side per unit down. *frame* is (along, across, down);
    *span* and *levels* bound it along and down, both from *origin*."""
    along, across, down = frame
    vanishes = -(sum(widths) - THINNEST) / (2 * rate)
    high, low = max(levels[0], vanishes), levels[1]

    def corners(level: float) -> list[Vector]:
        at = origin + down * level
        front, back = widths[0] + level * rate, -widths[1] - level * rate
        return [
            at + along * span[0] + across * back,
            at + along * span[1] + across * back,
            at + along * span[1] + across * front,
            at + along * span[0] + across * front,
        ]

    made = polyhedron(corners(high), corners(low))
    return Wedge(
        made.solid,
        made.top if vanishes > levels[0] else None,
        made.sides[0][0],
        made.sides[2][0],
    )


def within(slab: Slab, limits: Wedge, names: tuple[str, str]) -> Slab:
    """*slab* cut to *limits*, every role carried over; *names* label the
    wedge's back and front."""
    maker = BRepAlgoAPI_Common(slab.solid, limits.solid)
    if not maker.IsDone():
        raise BooleanError(
            "The draft could not be applied to the rib. Change the draft angle or "
            "the line slightly."
        )

    def now(face: Face) -> list[Face]:
        if maker.IsDeleted(face.wrapped):
            return []
        parts = [Face(TopoDS.Face_s(s)) for s in items_of(maker.Modified(face.wrapped))]
        return parts or [face]

    def each(faces: Sequence[Face]) -> list[Face]:
        return [part for face in faces for part in now(face)]

    solids = Solid(maker.Shape()).solids()
    if len(solids) != 1:
        raise BooleanError(
            "The draft splits the rib in two. Use a smaller draft angle."
        )
    out = Slab(solids[0].wrapped)
    out.drawn = each(slab.drawn)
    out.extended = [(part, edge) for face, edge in slab.extended for part in now(face)]
    out.far_ends = each(slab.far_ends)
    out.far_floor = each(slab.far_floor)
    out.vanishing = [] if limits.cap is None else now(limits.cap)
    out.names = [(part, name) for face, name in slab.names for part in now(face)]
    out.names += [(part, names[0]) for part in now(limits.back)]
    out.names += [(part, names[1]) for part in now(limits.front)]
    return out
