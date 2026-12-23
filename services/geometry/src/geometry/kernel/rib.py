"""Rib and Web: thin walls grown from open sketch lines to the body (RIB-WEB).

The semantics are Fusion 360's *Rib* and *Web* and SolidWorks' *Rib* (docs/
RESEARCH.md §34). Two directions:

* ``parallel`` (Rib): the line is the rib's top edge seen from the side. It
  grows IN the sketch plane, square to the chord of its chain, and is thick
  across the plane;
* ``normal`` (Web): the lines are seen from above. They grow along the sketch
  normal and are thick in the plane; lines may cross and branch.

**To Next is a boolean, not a measurement.** Each line becomes an oversized
slab (its ends run on past the body, its depth past the body), the body is cut
out of the slab, and only the pieces that own a stretch of the DRAWN line are
kept. Those pieces are exactly the space between the line and the body, so a
drafted wall, a rounded floor, a boss in the way or a sloping rim shapes the
rib without a special case. A kept piece that still owns a face of the slab's
far limits was not closed off by the body: that is a typed refusal
(:class:`RibError`), never a rib that hangs in the air or runs outside. All
of it is read from OCCT's boolean history, so no sampling can miss a gap.

A web line's END is extended on its own: from the drawn end to the first wall
OR the first other web, so a line that stops short of a crossing one ties into
it and does not run on into the next compartment. An end drawn ON another web is
pulled back clear of it and grown again to its near face
(:mod:`geometry.kernel.web_joints`), so a slanted tee closes on both sides. A
chain's sharp corners are mitred.

DETERMINISM (RESEARCH §9): curves are visited in entity order, chains start at
the first free end in that order and are then oriented by geometry (toward the
sketch's +x, or +y when upright), so neither the side a one-sided thickness
lands on nor the growth direction depends on which way a line was drawn.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false

import math
from collections.abc import Sequence
from dataclasses import dataclass, field, replace
from typing import Literal

import numpy as np
from build123d import Edge, Face, GeomType, Plane, Solid, Vector, Vertex, Wire
from loft_wire.sketch import SketchEntity, SketchPoint
from OCP.Bnd import Bnd_Box
from OCP.BRep import BRep_Builder, BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Curve
from OCP.BRepAlgoAPI import BRepAlgoAPI_Cut
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepBuilderAPI import BRepBuilderAPI_MakeEdge
from OCP.BRepPrimAPI import BRepPrimAPI_MakePrism
from OCP.gp import gp_Circ, gp_Pnt
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE, TopAbs_SOLID
from OCP.TopExp import TopExp, TopExp_Explorer
from OCP.TopoDS import TopoDS, TopoDS_Compound, TopoDS_Shape
from OCP.TopTools import (
    TopTools_IndexedDataMapOfShapeListOfShape,
    TopTools_ListOfShape,
)

from geometry.kernel.boolean_guard import BooleanError, MeasuredBody
from geometry.kernel.extrude import (
    PROFILE_WIRE_TOLERANCE,
    ProfileNotClosedError,
    combine_body_measured,
    entity_edges,
)
from geometry.kernel.healing import clean_shape, shape_volume
from geometry.kernel.lumps import lump_sort_key
from geometry.kernel.naming import interior_points
from geometry.kernel.path_chain import reversed_edge
from geometry.kernel.properties import volume_properties
from geometry.kernel.tolerances import KERNEL_LINEAR_TOL_MM
from geometry.kernel.types import BodyShape
from geometry.kernel.web_joints import FlatCurve, Landing, landing

RibDirection = Literal["parallel", "normal"]
RibSide = Literal["symmetric", "one_side", "other_side"]
RibErrorCode = Literal[
    "rib_line_closed",
    "rib_line_unsupported",
    "rib_ends_open",
    "rib_misses_body",
    "rib_no_room",
    "rib_opening",
    "rib_too_many_lines",
]

#: Points taken along a curve to check it does not double back.
_SAMPLES = 32

#: A rib line may not run closer than this to its own growth direction (a line
#: along it has no width to grow), and a chain may not fold back on itself
#: sharper than :data:`_MIN_CORNER_DEG`, where the mitre runs away.
_MIN_LEAN = math.sin(math.radians(0.5))
_MIN_CORNER_DEG = 5.0

#: Two curves that turn less than this (rad) meet smoothly: no mitre.
_SMOOTH_RAD = 1e-6

#: The joined volume must be body + rib, since the two only touch: to
#: :data:`_JOIN_REL_TOL` of the whole or :data:`_JOIN_RIB_TOL` of the rib. The
#: fast volume is out by up to 1e-5 on a body with blended corners, so a miss is
#: asked again of the exact integrator, to the first bound, before anything is
#: refused (:func:`_adds_up`).
_JOIN_REL_TOL = 1e-6
_JOIN_RIB_TOL = 1e-3


class RibError(ValueError):
    """The rib cannot be built as asked; :attr:`code` is the feature error."""

    def __init__(self, code: RibErrorCode, message: str) -> None:
        super().__init__(message)
        self.code: RibErrorCode = code


_ENDS_OPEN = (
    "An end of the rib never meets a wall: the line runs past the body, or its "
    "extension leaves through an opening. End the line inside the body, or on "
    "the face it should meet; if the rib grows away from the body, flip its "
    "direction."
)
_PAST = (
    "An end of the rib never meets a wall: the line, or its extension, runs past "
    "the body. End the line inside the body, and draw it lower than the walls."
)
#: The most lines and arcs one rib takes. A 40-line lattice builds and joins in
#: about 12 s of CPU and a 50-line one in 27, on a plain tray; the gateway gives
#: the whole part 90 s.
MAX_RIB_LINES = 40
_TOO_MANY = (
    f"The sketch has {{count}} lines, and one rib takes at most {MAX_RIB_LINES}. "
    "Split them over two sketches and two ribs, or pattern a smaller rib."
)
_OPENING = (
    "The rib would run out of the body through an opening: a hole in the floor "
    "under it, or a window in a wall it grows to. Make the opening after the "
    "rib, move the line clear of it, or use a fixed depth above it."
)
_PARTLY = (
    "A line ends on the very corner or tip of another web, so only part of its "
    "width lands there. Move its end along the other line, or on past it."
)
_LINE_CONTACT = (
    "Two of the rib's lines would touch along an edge only, which is not a "
    "solid joint. Move one so that they overlap, or change the thickness's side."
)
_MISSES = (
    "Part of the rib finds no body to land on in the direction it grows. Flip "
    "the direction, move the line over the body, or use a fixed depth."
)
_INSIDE = (
    "The line lies inside the body, so the rib would add nothing. Draw it where "
    "the rib's outer edge should be."
)
_TOO_SHORT = (
    "A line is too short for the web's thickness: it lies wholly inside the "
    "corner or the web it joins. Make it longer, or the web thinner."
)
_CLOSED = (
    "A rib is grown from open lines, and this sketch has a closed one. Delete a "
    "side of it, or extrude the closed profile instead."
)


@dataclass(frozen=True)
class RibSpec:
    """What to build: ``depth`` ``None`` is To Next."""

    direction: RibDirection
    thickness: float
    side: RibSide
    depth: float | None
    flip: bool

    def widths(self) -> tuple[float, float]:
        """How far the thickness reaches on (one side, the other side)."""
        if self.side == "symmetric":
            return self.thickness / 2.0, self.thickness / 2.0
        if self.side == "one_side":
            return self.thickness, 0.0
        return 0.0, self.thickness


@dataclass(frozen=True)
class RibTool:
    """The rib's material: one solid per separate piece, and each face's label
    (``None`` for one the build cannot name)."""

    solids: list[Solid]
    labels: list[tuple[Face, str | None]]


# --- chains -----------------------------------------------------------------------


@dataclass(frozen=True)
class _Piece:
    edge: Edge
    entity: str


@dataclass(frozen=True)
class _Chain:
    """Curves joined end to end, travelled in order. ``free_*``: that end joins
    no other curve."""

    pieces: list[_Piece]
    free_start: bool
    free_end: bool

    @property
    def start(self) -> Vector:
        return self.pieces[0].edge.position_at(0)

    @property
    def end(self) -> Vector:
        return self.pieces[-1].edge.position_at(1)


def rib_curves(entities: Sequence[SketchEntity]) -> Sequence[SketchEntity]:
    """The curves a rib grows from: the drawn ones (construction and points
    excluded), or the projected ones in a sketch that holds nothing else."""
    curves = [
        e for e in entities if not e.construction and not isinstance(e, SketchPoint)
    ]
    drawn = [e for e in curves if e.projection is None]
    return drawn or curves


def _pieces(plane: Plane, entities: Sequence[SketchEntity]) -> list[_Piece]:
    pieces: list[_Piece] = []
    try:
        for entity in rib_curves(entities):
            pieces.extend(_Piece(e, entity.id) for e in entity_edges(plane, entity))
    except ProfileNotClosedError as exc:
        raise RibError("rib_line_unsupported", str(exc)) from exc
    if not pieces:
        raise RibError(
            "rib_line_unsupported",
            "The sketch has no line to grow a rib from. Draw an open line or arc.",
        )
    for piece in pieces:
        if (
            piece.edge.position_at(0) - piece.edge.position_at(1)
        ).length <= PROFILE_WIRE_TOLERANCE:
            raise RibError("rib_line_closed", _CLOSED)
    return pieces


def _node(nodes: list[Vector], point: Vector) -> int:
    for index, at in enumerate(nodes):
        if (at - point).length <= PROFILE_WIRE_TOLERANCE:
            return index
    nodes.append(point)
    return len(nodes) - 1


def _chains(pieces: Sequence[_Piece], plane: Plane) -> tuple[list[_Chain], list[int]]:
    """The pieces joined into chains that end at free ends and branch points,
    with each chain oriented by :func:`_oriented`; and every node's degree."""
    nodes: list[Vector] = []
    ends = [
        (_node(nodes, p.edge.position_at(0)), _node(nodes, p.edge.position_at(1)))
        for p in pieces
    ]
    at: list[list[int]] = [[] for _ in nodes]
    for index, (a, b) in enumerate(ends):
        at[a].append(index)
        at[b].append(index)
    used: set[int] = set()
    chains: list[_Chain] = []
    for first, (a, b) in enumerate(ends):
        for start in (a, b):
            if first in used or len(at[start]) == 2:
                continue
            run: list[_Piece] = []
            piece, node = first, start
            while True:
                used.add(piece)
                forward = ends[piece][0] == node
                edge = pieces[piece].edge
                run.append(
                    _Piece(
                        edge if forward else reversed_edge(edge), pieces[piece].entity
                    )
                )
                node = ends[piece][1] if forward else ends[piece][0]
                if len(at[node]) != 2:
                    break
                piece = next(p for p in at[node] if p != piece)
            if node == start:
                raise RibError("rib_line_closed", _CLOSED)
            chain = _Chain(run, len(at[start]) == 1, len(at[node]) == 1)
            chains.append(_oriented(chain, plane))
    if len(used) != len(pieces):  # what is left has no free end: a loop
        raise RibError("rib_line_closed", _CLOSED)
    return chains, [len(held) for held in at]


def _oriented(chain: _Chain, plane: Plane) -> _Chain:
    """*chain* travelled toward the sketch's +x (+y when its chord is upright)."""
    chord = chain.end - chain.start
    x, y = chord.dot(plane.x_dir), chord.dot(plane.y_dir)
    slack = 1e-6 * chord.length
    if x > slack or (abs(x) <= slack and y >= 0):
        return chain
    pieces = [_Piece(reversed_edge(p.edge), p.entity) for p in reversed(chain.pieces)]
    return _Chain(pieces, chain.free_end, chain.free_start)


# --- slabs ------------------------------------------------------------------------


@dataclass
class _Slab:
    """A prism with its faces by role.

    ``drawn`` are the faces under the user's line (keeping a piece means it
    owns one), ``extended`` the tops of its extensions, ``far_ends`` /
    ``far_floor`` the limits a closed-off piece never owns, ``seam`` the end
    face an extension grows from."""

    solid: TopoDS_Shape
    drawn: list[Face] = field(default_factory=list[Face])
    extended: list[tuple[Face, Edge]] = field(default_factory=list[tuple[Face, Edge]])
    far_ends: list[Face] = field(default_factory=list[Face])
    far_floor: list[Face] = field(default_factory=list[Face])
    seam: list[Face] = field(default_factory=list[Face])
    names: list[tuple[Face, str | None]] = field(
        default_factory=list[tuple[Face, str | None]]
    )


class _Prism:
    """``BRepPrimAPI_MakePrism`` of a planar face, with its history."""

    def __init__(self, edges: Sequence[Edge], sweep: Vector) -> None:
        face = Face(Wire(list(edges)))
        # The face builder may re-create or flip edges, so the swept faces are
        # asked for by the face's own edges, matched to the given ones.
        self._own = face.edges()
        self._maker = BRepPrimAPI_MakePrism(face.wrapped, sweep.wrapped)
        self.solid = Solid(TopoDS.Solid_s(self._maker.Shape())).wrapped
        self.first = Face(TopoDS.Face_s(self._maker.FirstShape()))
        self.last = Face(TopoDS.Face_s(self._maker.LastShape()))

    def side(self, edge: Edge) -> Face:
        middle = edge.position_at(0.5)
        own = min(self._own, key=lambda e: (e.position_at(0.5) - middle).length)
        return Face(TopoDS.Face_s(self._maker.Generated(own.wrapped).First()))


def _box(body: BodyShape, edges: Sequence[Edge]) -> Bnd_Box:
    box = Bnd_Box()
    BRepBndLib.Add_s(body.wrapped, box, False)
    for edge in edges:
        BRepBndLib.Add_s(edge.wrapped, box, False)
    return box


def _corners(box: Bnd_Box) -> list[Vector]:
    x0, y0, z0, x1, y1, z1 = box.Get()
    return [Vector(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]


def _diagonal(box: Bnd_Box) -> float:
    corners = _corners(box)
    return (corners[-1] - corners[0]).length


@dataclass(frozen=True)
class _Cut:
    """The pieces of a slab left outside the shapes cut from it."""

    maker: BRepAlgoAPI_Cut
    solids: list[Solid]

    def owners(self, face: Face) -> list[tuple[int, Face]]:
        """The pieces that own (part of) the slab's *face*, with that part."""
        if self.maker.IsDeleted(face.wrapped):
            return []
        parts = [Face(TopoDS.Face_s(s)) for s in self.maker.Modified(face.wrapped)]
        out: list[tuple[int, Face]] = []
        for part in parts or [face]:
            for index, solid in enumerate(self.solids):
                if any(f.wrapped.IsSame(part.wrapped) for f in solid.faces()):
                    out.append((index, part))
        return out

    def owned(self, faces: Sequence[Face]) -> set[int]:
        return {index for face in faces for index, _ in self.owners(face)}


def _cut(slab: TopoDS_Shape, tools: Sequence[TopoDS_Shape]) -> _Cut:
    arguments, cutters = TopTools_ListOfShape(), TopTools_ListOfShape()
    arguments.Append(slab)
    for tool in tools:
        cutters.Append(tool)
    maker = BRepAlgoAPI_Cut()
    maker.SetArguments(arguments)
    maker.SetTools(cutters)
    maker.SetNonDestructive(True)
    maker.Build()
    if not maker.IsDone():
        raise BooleanError(
            "The rib could not be trimmed to the body: it may graze a face or run "
            "exactly along one. Move the line or change the thickness slightly."
        )
    solids: list[Solid] = []
    walk = TopExp_Explorer(maker.Shape(), TopAbs_SOLID)
    while walk.More():
        solids.append(Solid(TopoDS.Solid_s(walk.Current())))
        walk.Next()
    return _Cut(maker, solids)


def _kept(slab: _Slab, cut: _Cut, keep: set[int]) -> list[Solid]:
    """The pieces *keep* of *slab*, once none of them leaks.

    Raises:
        RibError: a kept piece reaches a far limit of the slab
            (``rib_ends_open``, ``rib_misses_body``), or comes back up through
            the extended top beyond a wall (an opening in it).
    """
    if not keep:
        return []
    open_ends = bool(keep & cut.owned(slab.far_ends))
    open_floor = bool(keep & cut.owned(slab.far_floor))
    if open_ends or open_floor:
        whole = shape_volume(Solid(slab.solid))
        untouched = len(cut.solids) == 1 and math.isclose(
            shape_volume(cut.solids[0]), whole, rel_tol=1e-9
        )
        if open_ends and not untouched:
            raise RibError("rib_ends_open", _ENDS_OPEN)
        raise RibError("rib_misses_body", _MISSES)
    for face, end in slab.extended:
        for index, part in cut.owners(face):
            if index in keep and part.distance_to(end) > KERNEL_LINEAR_TOL_MM:
                raise RibError("rib_ends_open", _ENDS_OPEN)
    return [cut.solids[index] for index in sorted(keep)]


# --- Rib: in the sketch plane --------------------------------------------------------


def _check_lean(chain: _Chain, along: Vector, *, strict: bool) -> None:
    """Refuse a chain that doubles back (or, at an end or when *strict*, runs
    along) the growth direction, *along* being its chord."""
    last = len(chain.pieces) - 1
    for index, piece in enumerate(chain.pieces):
        for k in range(_SAMPLES + 1):
            lean = piece.edge.tangent_at(k / _SAMPLES).normalized().dot(along)
            tip = (index == 0 and k == 0) or (index == last and k == _SAMPLES)
            if lean < (_MIN_LEAN if tip or strict else -1e-9):
                raise RibError(
                    "rib_line_unsupported",
                    "The rib line doubles back or runs along the direction the "
                    "rib grows in, so it does not bound one rib. Draw it as the "
                    "rib's outer edge, from wall to wall, or grow the rib "
                    "normal to the sketch.",
                )


def _rib_slab(chain: _Chain, spec: RibSpec, plane: Plane, body: BodyShape) -> _Slab:
    """One chain's slab: its ends run on along their tangents, and the region
    under them (to past the body, or ``depth``) is thick across the plane."""
    chord = chain.end - chain.start
    if chord.length <= KERNEL_LINEAR_TOL_MM:
        raise RibError("rib_line_closed", _CLOSED)
    along = chord.normalized()
    _check_lean(chain, along, strict=spec.depth is not None)
    grow = along.cross(plane.z_dir) * (-1.0 if spec.flip else 1.0)
    edges = [piece.edge for piece in chain.pieces]
    box = _box(body, edges)
    reach = 2.0 * _diagonal(box) + 1.0
    first = chain.start - edges[0].tangent_at(0).normalized() * reach
    last = chain.end + edges[-1].tangent_at(1).normalized() * reach
    ahead = Edge.make_line(first, chain.start)
    behind = Edge.make_line(chain.end, last)
    top = [ahead, *edges, behind]
    if spec.depth is None:
        level = max(p.dot(grow) for p in [*_corners(box), first, last]) + 1.0
        low_first = first + grow * (level - first.dot(grow))
        low_last = last + grow * (level - last.dot(grow))
        floor = [Edge.make_line(low_last, low_first)]
    else:
        shift = grow * spec.depth
        low_first, low_last = first + shift, last + shift
        floor = [e.translate(shift) for e in top]
    sides = [Edge.make_line(last, low_last), Edge.make_line(low_first, first)]

    one, other = spec.widths()
    slide = plane.z_dir * -other
    outline = [e.translate(slide) for e in [*top, *sides, *floor]]
    prism = _Prism(outline, plane.z_dir * (one + other))
    faces = [prism.side(e) for e in outline]
    n = len(edges)
    slab = _Slab(prism.solid)
    slab.drawn = faces[1 : n + 1]
    across = plane.z_dir * (one + other)
    slab.extended = [
        (faces[i], Edge.make_line(tip + slide, tip + slide + across))
        for i, tip in ((0, chain.start), (n + 1, chain.end))
    ]
    slab.far_ends = faces[n + 2 : n + 4]
    if spec.depth is None:
        slab.far_floor = faces[n + 4 :]
    key = min(piece.entity for piece in chain.pieces)
    ids = [piece.entity for piece in chain.pieces]
    # A straight end's extension is the same plane, so it is the same face.
    tips = [
        ids[0] if edges[0].geom_type == GeomType.LINE else f"{ids[0]}:start",
        ids[-1] if edges[-1].geom_type == GeomType.LINE else f"{ids[-1]}:end",
    ]
    tops = [tips[0], *ids, tips[1]]
    slab.names = [(faces[i], f"top:{eid}") for i, eid in enumerate(tops)]
    if spec.depth is not None:
        slab.names += [
            (faces[n + 4 + i], f"bottom:{eid}") for i, eid in enumerate(tops)
        ]
    slab.names += [(prism.first, f"back:{key}"), (prism.last, f"front:{key}")]
    return slab


def _build_parallel(
    chains: Sequence[_Chain], spec: RibSpec, plane: Plane, body: BodyShape
) -> tuple[list[Solid], list[tuple[Face, str | None]]]:
    solids: list[Solid] = []
    names: list[tuple[Face, str | None]] = []
    for chain in chains:
        slab = _rib_slab(chain, spec, plane, body)
        cut = _cut(slab.solid, [body.wrapped])
        kept = _kept(slab, cut, cut.owned(slab.drawn))
        if not kept:
            raise RibError("rib_no_room", _INSIDE)
        solids += kept
        names += slab.names
    return solids, names


# --- Web: along the sketch normal -----------------------------------------------------


def _left(tangent: Vector, plane: Plane) -> Vector:
    """The unit normal to the left of *tangent* in the sketch."""
    return plane.z_dir.cross(tangent.normalized())


def _offset(edge: Edge, by: float, plane: Plane) -> Edge:
    """*edge* moved *by* to its left (exact for a line and an arc)."""
    if edge.geom_type == GeomType.LINE:
        shift = _left(edge.tangent_at(0), plane) * by
        return Edge.make_line(edge.position_at(0) + shift, edge.position_at(1) + shift)
    curve = BRepAdaptor_Curve(edge.wrapped)
    circle = curve.Circle()
    centre = circle.Location()
    out = (
        edge.position_at(0) - Vector(centre.X(), centre.Y(), centre.Z())
    ).normalized()
    radius = circle.Radius() + by * _left(edge.tangent_at(0), plane).dot(out)
    if radius <= KERNEL_LINEAR_TOL_MM:
        raise RibError(
            "rib_line_unsupported",
            "The web is too thick for an arc in its sketch: the inside of the "
            "bend would fold over itself. Use a thinner web or a larger radius.",
        )
    made = BRepBuilderAPI_MakeEdge(
        gp_Circ(circle.Position(), radius),
        curve.FirstParameter(),
        curve.LastParameter(),
    )
    return Edge(made.Edge())


@dataclass(frozen=True)
class _Band:
    """One curve's band (or a corner's mitre) in the sketch, as its outline;
    ``labels`` name the face each outline edge sweeps."""

    outline: list[Edge]
    labels: list[str | None]
    #: A mitre's corner point.
    corner: Vector = field(default_factory=Vector)


@dataclass(frozen=True)
class _Slant:
    """A one-sided band's ends cut back on the inside of a sharp corner: by how
    much, at its start and its end (see :func:`_slants`)."""

    start: float = 0.0
    end: float = 0.0


#: A band whose ends are both square.
_SQUARE = _Slant()


def _slants(chain: _Chain, spec: RibSpec, plane: Plane) -> list[_Slant]:
    """Where a one-sided chain turns by more than a right angle toward its own
    thickness, a square end would stick out through the other line's outer
    face. Each band there ends along the other line instead."""
    one, other = spec.widths()
    width = max(one, other)
    starts = [0.0] * len(chain.pieces)
    ends = [0.0] * len(chain.pieces)
    if one == 0 or other == 0:
        for i, (a, b) in enumerate(zip(chain.pieces, chain.pieces[1:], strict=False)):
            into = a.edge.tangent_at(1).normalized()
            out = b.edge.tangent_at(0).normalized()
            turn = math.atan2(into.cross(out).dot(plane.z_dir), into.dot(out))
            if abs(turn) <= math.pi / 2 or (turn > 0) != (one > 0):
                continue
            if not (_straight(a) and _straight(b)):
                raise RibError(
                    "rib_line_unsupported",
                    "An arc meets a line at a sharp corner, on the side a "
                    "one-sided thickness fills. Use a symmetric thickness or the "
                    "other side.",
                )
            ends[i] = starts[i + 1] = -width / math.tan(abs(turn))
    for piece, start, end in zip(chain.pieces, starts, ends, strict=True):
        if start + end and start + end >= piece.edge.length - KERNEL_LINEAR_TOL_MM:
            raise RibError("rib_line_unsupported", _TOO_SHORT)
    return [_Slant(a, b) for a, b in zip(starts, ends, strict=True)]


def _straight(piece: _Piece) -> bool:
    return piece.edge.geom_type == GeomType.LINE


def _band(piece: _Piece, spec: RibSpec, plane: Plane, slant: _Slant = _SQUARE) -> _Band:
    if piece.edge.geom_type not in (GeomType.LINE, GeomType.CIRCLE):
        raise RibError(
            "rib_line_unsupported",
            "A web normal to the sketch takes lines and arcs only; a spline is "
            "in its sketch. Redraw it with arcs, or grow a rib in the sketch plane.",
        )
    one, other = spec.widths()
    left, right = _offset(piece.edge, one, plane), _offset(piece.edge, -other, plane)
    if slant.start or slant.end:
        inner = left if one > 0 else right
        along = piece.edge.tangent_at(0).normalized()
        inner = Edge.make_line(
            inner.position_at(0) + along * slant.start,
            inner.position_at(1) - along * slant.end,
        )
        left, right = (inner, right) if one > 0 else (left, inner)
    return _Band(
        [left, right, _between(left, right, 0), _between(left, right, 1)],
        [f"left:{piece.entity}", f"right:{piece.entity}", None, None],
    )


def _between(left: Edge, right: Edge, end: int) -> Edge:
    """The line across a band at *end* (0 or 1): both sides run the same way."""
    return Edge.make_line(left.position_at(end), right.position_at(end))


def _mitre(
    at: Vector,
    into: tuple[Vector, _Piece],
    out: tuple[Vector, _Piece],
    spec: RibSpec,
    plane: Plane,
) -> _Band | None:
    """The outside of the corner where a chain turns at *at*, arriving along
    ``into`` and leaving along ``out``; ``None`` where there is none."""
    a, b = into[0].normalized(), out[0].normalized()
    turn = math.atan2(a.cross(b).dot(plane.z_dir), a.dot(b))
    if math.pi - abs(turn) < math.radians(_MIN_CORNER_DEG):
        raise RibError(
            "rib_line_unsupported",
            "Two of the lines fold back on each other at almost no angle, so "
            "their corner cannot be mitred. Open the angle or remove one.",
        )
    one, other = spec.widths()
    left = turn < 0  # turning right leaves the gap on the left
    width = one if left else other
    if abs(turn) <= _SMOOTH_RAD or width <= 0:
        return None
    sign = 1.0 if left else -1.0
    na, nb = _left(a, plane) * sign, _left(b, plane) * sign
    tip = at + (na + nb) * (width / (1.0 + na.dot(nb)))
    points = [at, at + na * width, tip, at + nb * width]
    name = "left" if left else "right"

    def label(piece: _Piece) -> str | None:
        straight = piece.edge.geom_type == GeomType.LINE
        return f"{name}:{piece.entity}" if straight else None

    return _Band(
        [Edge.make_line(points[i], points[(i + 1) % 4]) for i in range(4)],
        [None, label(into[1]), label(out[1]), None],
        at,
    )


def _mitres(chains: Sequence[_Chain], spec: RibSpec, plane: Plane) -> list[_Band]:
    """Every corner's mitre: along each chain, then at each branch point (the
    one gap wider than half a turn, when there is one)."""
    out: list[_Band | None] = []
    for chain in chains:
        for a, b in zip(chain.pieces, chain.pieces[1:], strict=False):
            tangents = (a.edge.tangent_at(1), b.edge.tangent_at(0))
            at = b.edge.position_at(0)
            out.append(_mitre(at, (tangents[0], a), (tangents[1], b), spec, plane))
    nodes: list[Vector] = []
    leaving: list[list[tuple[Vector, _Piece]]] = []
    for chain in chains:
        ends = (
            (chain.free_start, chain.start, chain.pieces[0], 0),
            (chain.free_end, chain.end, chain.pieces[-1], 1),
        )
        for free, at, piece, end in ends:
            if free:
                continue
            node = _node(nodes, at)
            if node == len(leaving):
                leaving.append([])
            tangent = piece.edge.tangent_at(end) * (1.0 if end == 0 else -1.0)
            leaving[node].append((tangent, piece))
    for at, arms in zip(nodes, leaving, strict=True):
        if spec.side != "symmetric":
            raise RibError(
                "rib_line_unsupported",
                "Three or more lines meet at one point, where a one-sided "
                "thickness has no single side. Use a symmetric thickness.",
            )
        angle = [
            math.atan2(t.dot(plane.y_dir), t.dot(plane.x_dir)) % math.tau
            for t, _ in arms
        ]
        order = sorted(range(len(arms)), key=lambda i: angle[i])
        for here, after in zip(order, [*order[1:], order[0]], strict=True):
            gap = (angle[after] - angle[here]) % math.tau
            if gap > math.pi + _SMOOTH_RAD:
                tangent, piece = arms[here]
                out.append(_mitre(at, (-tangent, piece), arms[after], spec, plane))
    return [band for band in out if band is not None]


def _web_slab(band: _Band, sweep: Vector, *, to_next: bool) -> _Slab:
    prism = _Prism(band.outline, sweep)
    slab = _Slab(prism.solid, drawn=[prism.first])
    slab.far_floor = [prism.last] if to_next else []
    slab.names = [(prism.first, "top")]
    if not to_next:
        slab.names.append((prism.last, "bottom"))
    slab.names += [
        (prism.side(edge), label)
        for edge, label in zip(band.outline, band.labels, strict=True)
        if label is not None
    ]
    return slab


@dataclass(frozen=True)
class _WebEnd:
    """A free end of a web line: where, which way out, and the curve it ends.
    ``landing`` when it lies on other webs."""

    at: Vector
    outward: Vector
    piece: _Piece
    owner: int
    tail: str
    landing: Landing | None = None


@dataclass(frozen=True)
class _Web:
    """One drawn curve on its way to being a web: its place in its chain."""

    piece: _Piece
    slant: _Slant
    flat: FlatCurve
    number: int
    free: tuple[bool, bool]
    #: The curves that share an end with it.
    beside: frozenset[int]


def _flat(piece: _Piece, spec: RibSpec, plane: Plane) -> FlatCurve:
    def xy(point: Vector) -> np.ndarray:
        rel = point - plane.origin
        return np.array([rel.dot(plane.x_dir), rel.dot(plane.y_dir)])

    edge = piece.edge
    one, other = spec.widths()
    a, b = xy(edge.position_at(0)), xy(edge.position_at(1))
    if _straight(piece):
        return FlatCurve(a, b, one, other)
    middle = edge.arc_center
    spoke = edge.position_at(0) - middle
    sense = spoke.cross(edge.tangent_at(0)).dot(plane.z_dir)
    turn = math.copysign(edge.length / edge.radius, sense)
    return FlatCurve(a, b, one, other, xy(middle), turn)


def _webs(chains: Sequence[_Chain], spec: RibSpec, plane: Plane) -> list[_Web]:
    nodes: list[Vector] = []
    ends = [
        (_node(nodes, p.edge.position_at(0)), _node(nodes, p.edge.position_at(1)))
        for chain in chains
        for p in chain.pieces
    ]
    out: list[_Web] = []
    for chain in chains:
        last = len(chain.pieces) - 1
        slants = _slants(chain, spec, plane)
        for slot, (piece, slant) in enumerate(zip(chain.pieces, slants, strict=True)):
            number = len(out)
            beside = frozenset(
                i
                for i, pair in enumerate(ends)
                if i != number and set(pair) & set(ends[number])
            )
            free = (chain.free_start and slot == 0, chain.free_end and slot == last)
            flat = _flat(piece, spec, plane)
            out.append(_Web(piece, slant, flat, number, free, beside))
    return out


def _run_ons(web: _Web, thickness: float) -> list[FlatCurve]:
    """The straight stretches a web is carried on by from its free ends, as far
    as another web's joint near its tip can need."""
    out: list[FlatCurve] = []
    for slot in (0, 1):
        if web.free[slot]:
            flat = web.flat if slot else web.flat.reversed()
            tip, travel = flat.at(np.array([flat.length]))
            far = tip[0] + travel[0] * 10 * thickness
            out.append(FlatCurve(tip[0], far, flat.left, flat.right))
    return out


def _free_ends(webs: Sequence[_Web], thickness: float) -> list[_WebEnd]:
    """The free ends, in drawing order, each with the webs it lands on."""

    def on(end: Vector, web: _Web) -> bool:
        return web.piece.edge.distance_to(Vertex(*end)) <= PROFILE_WIRE_TOLERANCE

    def tips(web: _Web) -> list[Vector]:
        return [web.piece.edge.position_at(i) for i in (0, 1) if web.free[i]]

    out: list[_WebEnd] = []
    for web in webs:
        for slot, tail in enumerate(("start", "end")):
            if not web.free[slot]:
                continue
            edge = web.piece.edge
            tip = edge.position_at(slot)
            others = [
                (w.number, (w.flat, *_run_ons(w, thickness)))
                for w in webs
                if w is not web
                and w.number not in web.beside
                # Drawn to end on THIS line, close to its tip: then it lands
                # here, and this line runs on past it.
                and (on(tip, w) or not any(on(at, web) for at in tips(w)))
            ]
            outward = edge.tangent_at(1) if slot else -edge.tangent_at(0)
            arm = web.flat if slot else web.flat.reversed()
            out.append(
                _WebEnd(
                    tip,
                    outward.normalized(),
                    web.piece,
                    web.number,
                    tail,
                    landing(arm, others, thickness),
                )
            )
    return out


def _part(edge: Edge, low: float, high: float) -> Edge:
    """*edge* from fraction *low* to *high* of its length."""
    a, b = edge.position_at(low), edge.position_at(high)
    if edge.geom_type == GeomType.LINE:
        return Edge.make_line(a, b)
    return Edge.make_three_point_arc(a, edge.position_at((low + high) / 2), b)


def _extension(
    end: _WebEnd, spec: RibSpec, plane: Plane, reach: float, sweep: Vector
) -> _Slab:
    """The slab that carries a web straight on from ``end.at``."""
    one, other = spec.widths()
    if end.tail == "start":  # travelling out of the start is travelling backward
        one, other = other, one
    left = _left(end.outward, plane)
    near = (end.at + left * one, end.at - left * other)
    far = tuple(p + end.outward * reach for p in near)
    outline = [
        Edge.make_line(near[0], far[0]),
        Edge.make_line(far[0], far[1]),
        Edge.make_line(far[1], near[1]),
        Edge.make_line(near[1], near[0]),
    ]
    sides = ("left", "right") if end.tail == "end" else ("right", "left")
    tail = "" if _straight(end.piece) else f":{end.tail}"
    labels = [
        f"{sides[0]}:{end.piece.entity}{tail}",
        None,
        f"{sides[1]}:{end.piece.entity}{tail}",
        None,
    ]
    return _grown(_Band(outline, labels), 3, 1, sweep, to_next=spec.depth is None)


def _grown(band: _Band, seam: int, far: int, sweep: Vector, *, to_next: bool) -> _Slab:
    """A slab that carries a web on across the outline edge *seam*, and must be
    closed off before the edge *far*."""
    slab = _web_slab(band, sweep, to_next=to_next)
    faces = [Face(TopoDS.Face_s(f.wrapped)) for f in Solid(slab.solid).faces()]

    def swept(edge: Edge) -> Face:
        middle = Vertex(*(edge.position_at(0.5) + sweep * 0.5))
        return min(faces, key=lambda f: f.distance_to(middle))

    slab.seam = [swept(band.outline[seam])]
    slab.far_ends = [swept(band.outline[far])]
    slab.extended = [(slab.drawn[0], band.outline[seam])]
    return slab


class _Growth:
    """A slab being trimmed one tool at a time, keeping at each step only what
    still carries on the *web* it grows from. Each cut then works on the short
    piece that is left, so a lattice costs one or two cuts an end rather than
    one cut against every web in it."""

    def __init__(self, slab: _Slab, web: Sequence[Solid]) -> None:
        self._slab = slab
        self._web = web
        self._whole = shape_volume(Solid(slab.solid))
        self._shape = slab.solid
        self._roles = {
            name: list(getattr(slab, name)) for name in ("far_ends", "far_floor")
        }
        self._roles["seam"] = list(slab.seam)
        self._roles["top"] = [face for face, _ in slab.extended]
        self.solids: list[Solid] = [Solid(slab.solid)]

    def cut(self, tool: TopoDS_Shape) -> None:
        cut = _cut(self._shape, [tool])
        keep = _carried_on(cut, self._roles["seam"], self._web)
        self.solids = [cut.solids[i] for i in sorted(keep)]
        self._roles = {
            name: [part for face in faces for i, part in cut.owners(face) if i in keep]
            for name, faces in self._roles.items()
        }
        held = TopoDS_Compound()
        builder = BRep_Builder()
        builder.MakeCompound(held)
        for solid in self.solids:
            builder.Add(held, solid.wrapped)
        self._shape = held

    def cut_near(self, tools: Sequence[tuple[TopoDS_Shape, Bnd_Box]]) -> None:
        """Cut by the *tools* that still reach what is left, in order."""
        for tool, box in tools:
            if self.solids and not box.IsOut(self.box()):
                self.cut(tool)

    def box(self) -> Bnd_Box:
        box = Bnd_Box()
        for solid in self.solids:
            BRepBndLib.Add_s(solid.wrapped, box, False)
        return box

    @property
    def untouched(self) -> bool:
        left = sum(shape_volume(s) for s in self.solids)
        return math.isclose(left, self._whole, rel_tol=1e-9)

    def runs_past(self) -> bool:
        """Whether the TOP runs from the web all the way out: nothing stands in
        the line's way. (A piece that only leaks lower down, by a hole, has its
        top closed off by a wall.)"""
        tops = [
            part
            for _, seam in self._slab.extended
            for part in self._roles["top"]
            if part.distance_to(seam) <= KERNEL_LINEAR_TOL_MM
        ]
        return any(
            top.distance_to(far) <= KERNEL_LINEAR_TOL_MM
            for top in tops
            for far in self._roles["far_ends"]
        )

    def closed(self, open_end: str | None = None) -> list[Solid]:
        """What is left, once none of it leaks. *open_end*: what it means here
        when the far end is reached, if not an opening in the body."""
        emerged = any(
            part.distance_to(seam) > KERNEL_LINEAR_TOL_MM
            for _, seam in self._slab.extended
            for part in self._roles["top"]
        )
        if open_end is not None and (self._roles["far_ends"] or emerged):
            raise RibError("rib_ends_open", open_end)
        if self._roles["far_ends"] or self._roles["far_floor"] or emerged:
            raise RibError("rib_opening", _OPENING)
        return self.solids


def _bounds(shape: TopoDS_Shape) -> Bnd_Box:
    box = Bnd_Box()
    BRepBndLib.Add_s(shape, box, False)
    return box


def _tools_from(
    at: Vector, slabs: Sequence[_Slab], bounds: Sequence[Bnd_Box], skip: set[int]
) -> list[tuple[TopoDS_Shape, Bnd_Box]]:
    """Every web but those in *skip*, nearest to *at* first."""
    here = Bnd_Box(gp_Pnt(at.X, at.Y, at.Z), gp_Pnt(at.X, at.Y, at.Z))
    away: list[tuple[float, int]] = [
        (float(bounds[i].Distance(here)), i) for i in range(len(slabs)) if i not in skip
    ]
    return [(slabs[i].solid, bounds[i]) for _, i in sorted(away)]


def _web_of(
    cuts: Sequence[_Cut], keeps: Sequence[set[int]], end: _WebEnd
) -> list[Solid]:
    """The built pieces of the web *end* belongs to."""
    return [cuts[end.owner].solids[i] for i in sorted(keeps[end.owner])]


def _land(
    end: _WebEnd,
    onto: Sequence[tuple[TopoDS_Shape, Bnd_Box]],
    web: Sequence[Solid],
    spec: RibSpec,
    plane: Plane,
    sweep: Vector,
    body: BodyShape,
) -> tuple[list[Solid], list[tuple[Face, str | None]]]:
    """An end that lies on other webs, grown on from where the *web* was pulled
    back to, as far as their near faces (*onto*)."""
    assert end.landing is not None
    solids: list[Solid] = []
    names: list[tuple[Face, str | None]] = []

    def grow(slab: _Slab, carries: Sequence[Solid]) -> list[Solid]:
        growth = _Growth(slab, carries)
        growth.cut(body.wrapped)
        growth.cut_near(onto)
        names.extend(slab.names)
        return growth.closed(_PARTLY)

    back, ahead = end.landing.back, end.landing.ahead
    if _straight(end.piece):
        stub = replace(end, at=end.at - end.outward * back)
        slab = _extension(stub, spec, plane, back + ahead, sweep)
        return grow(slab, web), names
    # An arc is carried on along itself, then straight for what it lacks.
    share = back / end.piece.edge.length
    low, high = (0.0, share) if end.tail == "start" else (1.0 - share, 1.0)
    bent = _band(
        _Piece(_part(end.piece.edge, low, high), end.piece.entity), spec, plane
    )
    # _band's outline: left, right, across the start, across the end.
    seam = 3 if end.tail == "start" else 2
    slab = _grown(bent, seam, 5 - seam, sweep, to_next=spec.depth is None)
    slab.far_ends = []
    solids += grow(slab, web)
    if solids:
        solids += grow(_extension(end, spec, plane, ahead, sweep), list(solids))
    return solids, names


def _build_normal(
    chains: Sequence[_Chain], spec: RibSpec, plane: Plane, body: BodyShape
) -> tuple[list[Solid], list[tuple[Face, str | None]]]:
    sense = plane.z_dir * (1.0 if spec.flip else -1.0)
    box = _box(body, [piece.edge for chain in chains for piece in chain.pieces])
    if spec.depth is None:
        ahead = max((c - plane.origin).dot(sense) for c in _corners(box))
        if ahead <= KERNEL_LINEAR_TOL_MM:
            raise RibError("rib_misses_body", _MISSES)
        sweep = sense * (ahead + 1.0)
    else:
        sweep = sense * spec.depth
    to_next = spec.depth is None

    def slab_of(band: _Band) -> _Slab:
        return _web_slab(band, sweep, to_next=to_next)

    # As drawn, each curve's whole band: what the other webs' ends stop at.
    mitres = _mitres(chains, spec, plane)
    bands = [
        _band(piece, spec, plane, slant)
        for chain in chains
        for piece, slant in zip(chain.pieces, _slants(chain, spec, plane), strict=True)
    ]
    webs = _webs(chains, spec, plane)
    whole = [slab_of(band) for band in [*bands, *mitres]]
    bounds = [_bounds(slab.solid) for slab in whole]

    # As built: less the stretch at an end that lands on another web.
    ends = _free_ends(webs, spec.thickness)
    slabs = list(whole)
    for web in webs:
        cut_back = [
            next(
                (
                    e.landing.back / web.flat.length
                    for e in ends
                    if e.owner == web.number and e.tail == tail and e.landing
                ),
                0.0,
            )
            for tail in ("start", "end")
        ]
        if not any(cut_back):
            continue
        slack = KERNEL_LINEAR_TOL_MM + web.slant.start + web.slant.end
        if (1.0 - sum(cut_back)) * web.flat.length <= slack:
            raise RibError("rib_line_unsupported", _TOO_SHORT)
        edge = _part(web.piece.edge, cut_back[0], 1.0 - cut_back[1])
        slabs[web.number] = slab_of(
            _band(_Piece(edge, web.piece.entity), spec, plane, web.slant)
        )

    cuts = [_cut(slab.solid, [body.wrapped]) for slab in slabs]
    keeps = [c.owned(slab.drawn) for slab, c in zip(slabs, cuts, strict=True)]
    if not any(keeps):
        raise RibError("rib_no_room", _INSIDE)

    solids: list[Solid] = []
    names: list[tuple[Face, str | None]] = []
    reach = 2.0 * _diagonal(box) + 1.0
    # A web with nothing at all in its way, below or beside, is off the body.
    clear = [
        len(cut.solids) == 1
        and math.isclose(
            shape_volume(cut.solids[0]), shape_volume(Solid(slab.solid)), rel_tol=1e-9
        )
        for slab, cut in zip(slabs, cuts, strict=True)
    ]
    if to_next and any(clear):
        raise RibError("rib_misses_body", _MISSES)

    # The ends that run on to a wall. A line that runs past the body is told so
    # before anything is said of leaks: its web leaks as well.
    grown: list[tuple[_WebEnd, _Slab, _Growth]] = []
    for end in ends:
        if end.landing is not None:
            continue
        slab = _extension(end, spec, plane, reach, sweep)
        growth = _Growth(slab, _web_of(cuts, keeps, end))
        growth.cut(body.wrapped)
        # A web that lands on this one stops at it, not the other way round.
        skip = {end.owner} | {
            e.owner for e in ends if e.landing and end.owner in e.landing.webs
        }
        growth.cut_near(_tools_from(end.at, whole, bounds, skip))
        if growth.runs_past():
            if clear[end.owner] and growth.untouched:
                raise RibError("rib_misses_body", _MISSES)
            raise RibError("rib_ends_open", _PAST)
        grown.append((end, slab, growth))
    for slab, cut, keep in zip(slabs, cuts, keeps, strict=True):
        if keep & cut.owned(slab.far_floor):
            raise RibError("rib_opening", _OPENING)
        solids += [cut.solids[i] for i in sorted(keep)]
        names += slab.names
    run_ons: dict[int, list[TopoDS_Shape]] = {}
    for end, slab, growth in grown:
        made = growth.closed()
        run_ons.setdefault(end.owner, []).extend(s.wrapped for s in made)
        solids += made
        names += slab.names

    # The ends drawn on another web, now that its run-on is known.
    for end in ends:
        if end.landing is None:
            continue
        landed = [webs[n].piece.edge for n in end.landing.webs]
        tools = [whole[n].solid for n in end.landing.webs]
        tools += [
            slab.solid
            for slab, mitre in zip(whole[len(webs) :], mitres, strict=True)
            if any(
                e.distance_to(Vertex(*mitre.corner)) <= PROFILE_WIRE_TOLERANCE
                for e in landed
            )
        ]
        tools += [part for n in end.landing.webs for part in run_ons.get(n, [])]
        onto = [(tool, _bounds(tool)) for tool in tools]
        web = _web_of(cuts, keeps, end)
        made, labels = _land(end, onto, web, spec, plane, sweep, body)
        solids += made
        names += labels
    return solids, names


def _carried_on(cut: _Cut, seam: Sequence[Face], web: Sequence[Solid]) -> set[int]:
    """The pieces of an extension that continue the kept *web*: their part of
    the seam lies on it. (The slab also reaches below the body, where another
    part of the seam continues nothing.)"""
    out: set[int] = set()
    for face in seam:
        for index, part in cut.owners(face):
            inside = [
                Vertex(p.X(), p.Y(), p.Z()) for p in interior_points(part.wrapped)
            ]
            if any(
                s.distance_to(v) <= KERNEL_LINEAR_TOL_MM for s in web for v in inside
            ):
                out.add(index)
    return out


# --- the feature ----------------------------------------------------------------------


def _exact_volume(shape: BodyShape) -> float:
    return volume_properties(shape).volume


def _adds_up(whole: BodyShape, body: BodyShape, rib: Solid, fast: float) -> bool:
    """Whether *whole* is *body* and *rib* set face to face: volumes that sum.
    *fast* is the difference by the fast volumes."""
    slack = _JOIN_REL_TOL * shape_volume(whole)
    if abs(fast) <= max(slack, _JOIN_RIB_TOL * shape_volume(rib)):
        return True
    gap = _exact_volume(whole) - _exact_volume(body) - _exact_volume(rib)
    return abs(gap) <= slack


def _line_contacts(shape: TopoDS_Shape) -> int:
    """The edges of *shape* that do not have exactly two faces about them: where
    two walls touch along a line without joining. Seam edges count twice on the
    one face, and a degenerate edge (a cone's tip) bounds nothing."""
    faces = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(shape, TopAbs_EDGE, TopAbs_FACE, faces)
    return sum(
        faces.FindFromIndex(i).Extent() != 2
        and not BRep_Tool.Degenerated_s(TopoDS.Edge_s(faces.FindKey(i)))
        for i in range(1, faces.Extent() + 1)
    )


def _united(solids: Sequence[Solid]) -> list[Solid]:
    """*solids* fused where they touch, in lump order."""
    if len(solids) == 1:
        return [clean_shape(solids[0])]
    fused = clean_shape(solids[0].fuse(*solids[1:]))
    if _line_contacts(fused.wrapped):
        raise RibError("rib_line_unsupported", _LINE_CONTACT)
    pieces = sorted(fused.solids(), key=lump_sort_key)
    # The bands overlap where lines cross, so only bounds hold here.
    volumes = [_exact_volume(s) for s in solids]
    volume = sum(_exact_volume(s) for s in pieces)
    slack = _JOIN_REL_TOL * sum(volumes)
    if not (max(volumes) - slack <= volume <= sum(volumes) + slack):
        raise BooleanError("The rib's lines could not be joined into one rib.")
    return pieces


def build_rib(
    plane: Plane, entities: Sequence[SketchEntity], spec: RibSpec, body: BodyShape
) -> RibTool:
    """The material a rib adds to *body*, trimmed to it (module docstring).

    Raises:
        RibError: the line is closed, cannot bound a rib, lies inside the
            body, or the body does not close the rib off.
        BooleanError: the kernel could not trim or join the pieces.
    """
    pieces = _pieces(plane, entities)
    if len(pieces) > MAX_RIB_LINES:
        raise RibError("rib_too_many_lines", _TOO_MANY.format(count=len(pieces)))
    chains, degrees = _chains(pieces, plane)
    if spec.direction == "parallel":
        if any(degree > 2 for degree in degrees):
            raise RibError(
                "rib_line_unsupported",
                "Three or more lines meet at one point. A rib in the sketch plane "
                "follows one line; to build crossing ribs, sketch them from above "
                "and grow them normal to the sketch.",
            )
        solids, names = _build_parallel(chains, spec, plane, body)
    else:
        solids, names = _build_normal(chains, spec, plane, body)
    return RibTool(_united(solids), names)


def join_rib(
    body: BodyShape, tools: Sequence[Solid], body_volume: float
) -> MeasuredBody:
    """Fuse the rib into *body*, checking the volume is exactly the sum.

    Raises:
        BooleanError: the fuse failed, or its volume is not body + rib.
    """
    joined = MeasuredBody(body, body_volume)
    for tool in tools:
        before = joined
        joined = combine_body_measured(
            before.shape, tool, "add", body_volume=before.volume
        )
        gap = joined.volume - before.volume - shape_volume(tool)
        if not _adds_up(joined.shape, before.shape, tool, gap):
            raise BooleanError(
                "The rib did not join the body cleanly, so its volume cannot be "
                "trusted. Move the line or change the thickness slightly."
            )
    return joined
