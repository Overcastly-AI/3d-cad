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
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from typing import Literal

import numpy as np
from build123d import Edge, Face, GeomType, Plane, Solid, Vector, Vertex
from loft_wire.sketch import SketchEntity, SketchPoint
from OCP.Bnd import Bnd_Box
from OCP.BRep import BRep_Builder, BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Curve
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepBuilderAPI import BRepBuilderAPI_MakeEdge
from OCP.gp import gp_Circ, gp_Pnt
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE
from OCP.TopExp import TopExp
from OCP.TopoDS import TopoDS, TopoDS_Compound, TopoDS_Shape
from OCP.TopTools import (
    TopTools_IndexedDataMapOfShapeListOfShape,
)

from geometry.kernel import rib_errors as say
from geometry.kernel.body_probe import BodyProbe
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
from geometry.kernel.properties import common_volumes, volume_properties
from geometry.kernel.rib_draft import (
    THINNEST,
    ArcSection,
    Taper,
    is_sliver,
    tapered,
    wedge,
    within,
)
from geometry.kernel.rib_errors import MAX_RIB_LINES, RibError
from geometry.kernel.rib_slabs import (
    Prism,
    Slab,
    SlabCut,
    box_of,
    corners_of,
    cut_slab,
    diagonal_of,
)
from geometry.kernel.tolerances import KERNEL_LINEAR_TOL_MM
from geometry.kernel.types import BodyShape
from geometry.kernel.web_joints import FlatCurve, Landing, landing
from geometry.kernel.web_walls import (
    PROBE_BACK,
    PROBE_IN,
    far_side,
    strays_at_corner,
    under_line,
)

RibDirection = Literal["parallel", "normal"]
RibSide = Literal["symmetric", "one_side", "other_side"]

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


@dataclass(frozen=True)
class RibSpec:
    """What to build: ``depth`` ``None`` is To Next. ``draft`` (degrees) leans
    each flank out toward the foot; ``at_base``: the thickness is given there."""

    direction: RibDirection
    thickness: float
    side: RibSide
    depth: float | None
    flip: bool
    draft: float = 0.0
    at_base: bool = False

    @property
    def rate(self) -> float:
        """How far each flank moves out per unit of depth."""
        return math.tan(math.radians(self.draft))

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
            raise RibError("rib_line_closed", say.CLOSED)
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
                raise RibError("rib_line_closed", say.CLOSED)
            chain = _Chain(run, len(at[start]) == 1, len(at[node]) == 1)
            chains.append(_oriented(chain, plane))
    if len(used) != len(pieces):  # what is left has no free end: a loop
        raise RibError("rib_line_closed", say.CLOSED)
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


def _kept(
    slab: Slab, cut: SlabCut, keep: set[int], leak: Callable[[list[Face]], RibError]
) -> list[Solid]:
    """The pieces *keep* of *slab*, once none of them leaks.

    Raises:
        RibError: a kept piece reaches a far limit of the slab
            (``rib_ends_open``, ``rib_misses_body``), or comes back up through
            the extended top beyond a wall (an opening in it).
    """
    if not keep:
        return []
    if keep & cut.owned(slab.vanishing):
        raise RibError("rib_draft_too_steep", say.DRAFT_THINS_OUT)
    open_ends = bool(keep & cut.owned(slab.far_ends))
    open_floor = bool(keep & cut.owned(slab.far_floor))
    if open_ends or open_floor:
        whole = shape_volume(Solid(slab.solid))
        untouched = len(cut.solids) == 1 and math.isclose(
            shape_volume(cut.solids[0]), whole, rel_tol=1e-9
        )
        if untouched:
            raise RibError("rib_misses_body", say.MISSES)
        raise leak([f for d in slab.drawn for i, f in cut.owners(d) if i in keep])
    for face, end in slab.extended:
        for index, part in cut.owners(face):
            if index in keep and part.distance_to(end) > KERNEL_LINEAR_TOL_MM:
                raise RibError("rib_opening", say.OPENING)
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


def _growth(chain: _Chain, spec: RibSpec, plane: Plane) -> Vector:
    """The way a rib grows: square to its chain's chord."""
    along = (chain.end - chain.start).normalized()
    return along.cross(plane.z_dir) * (-1.0 if spec.flip else 1.0)


def _rib_slab(chain: _Chain, spec: RibSpec, plane: Plane, body: BodyShape) -> Slab:
    """One chain's slab: its ends run on along their tangents, and the region
    under them (to past the body, or ``depth``) is thick across the plane."""
    chord = chain.end - chain.start
    if chord.length <= KERNEL_LINEAR_TOL_MM:
        raise RibError("rib_line_closed", say.CLOSED)
    along = chord.normalized()
    _check_lean(chain, along, strict=spec.depth is not None)
    grow = _growth(chain, spec, plane)
    edges = [piece.edge for piece in chain.pieces]
    box = box_of(body, edges)
    reach = 2.0 * diagonal_of(box) + 1.0
    first = chain.start - edges[0].tangent_at(0).normalized() * reach
    last = chain.end + edges[-1].tangent_at(1).normalized() * reach
    ahead = Edge.make_line(first, chain.start)
    behind = Edge.make_line(chain.end, last)
    top = [ahead, *edges, behind]
    if spec.depth is None:
        level = max(p.dot(grow) for p in [*corners_of(box), first, last]) + 1.0
        low_first = first + grow * (level - first.dot(grow))
        low_last = last + grow * (level - last.dot(grow))
        floor = [Edge.make_line(low_last, low_first)]
    else:
        shift = grow * spec.depth
        low_first, low_last = first + shift, last + shift
        floor = [e.translate(shift) for e in top]
    sides = [Edge.make_line(last, low_last), Edge.make_line(low_first, first)]

    one, other = spec.widths()
    ridge = _ridge(edges, grow) if spec.draft else 0.0
    wider = 0.0  # what the draft adds to a side by the deepest level
    if spec.draft:
        lows = [p.dot(grow) for p in (first, last, low_first, low_last)]
        lows.append(_reach_along(edges, grow) + (spec.depth or 0.0))
        wider = (max(lows) - ridge + 1.0) * spec.rate
    slide = plane.z_dir * -(other + wider)
    outline = [e.translate(slide) for e in [*top, *sides, *floor]]
    prism = Prism(outline, plane.z_dir * (one + other + 2 * wider))
    faces = [prism.side(e) for e in outline]
    n = len(edges)
    slab = Slab(prism.solid)
    slab.drawn = faces[1 : n + 1]

    def brink(tip: Vector) -> Edge:
        """The line across the rib's top at *tip*."""
        more = (tip.dot(grow) - ridge) * spec.rate if spec.draft else 0.0
        back = tip + plane.z_dir * -(other + more)
        return Edge.make_line(back, back + plane.z_dir * (one + other + 2 * more))

    slab.extended = [
        (faces[i], brink(tip)) for i, tip in ((0, chain.start), (n + 1, chain.end))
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
    if spec.draft:
        return _tilted(slab, chain, spec, plane, grow, ridge, key)
    slab.names += [(prism.first, f"back:{key}"), (prism.last, f"front:{key}")]
    return slab


def _reach_along(shapes: Sequence[Edge] | Sequence[Solid], way: Vector) -> float:
    """How far *shapes* reach along the unit vector *way*."""
    box = Bnd_Box()
    for shape in shapes:
        BRepBndLib.Add_s(shape.wrapped, box, False)
    corners = corners_of(box)
    middle = sum(corners, Vector()) * (1.0 / len(corners))
    size = diagonal_of(box) + 1.0
    sheet = Plane(middle + way * size, z_dir=way)
    screen = Face.make_rect(4 * size, 4 * size, sheet)
    return sheet.origin.dot(way) - min(s.distance_to(screen) for s in shapes)


def _ridge(edges: Sequence[Edge], grow: Vector) -> float:
    """The level, along *grow*, of the line's highest point."""
    return -_reach_along(edges, -grow)


def _tilted(
    slab: Slab,
    chain: _Chain,
    spec: RibSpec,
    plane: Plane,
    grow: Vector,
    ridge: float,
    key: str,
) -> Slab:
    """*slab* with both flanks leaning out as it grows: as thick as asked at the
    level of the line's highest point, square to the chain's chord."""
    along = (chain.end - chain.start).normalized()
    origin = chain.start + grow * (ridge - chain.start.dot(grow))
    rel = [Vector(*v) - origin for v in Solid(slab.solid).vertices()]
    spans = [v.dot(along) for v in rel]
    downs = [v.dot(grow) for v in rel]
    size = max(spans) - min(spans) + max(downs) - min(downs)
    limits = wedge(
        origin,
        (along, plane.z_dir, grow),
        (min(spans) - size, max(spans) + size),
        # Under its lowest corners a fixed depth can still bulge.
        (min(0.0, *downs) - 1.0, max(downs) + size),
        spec.widths(),
        spec.rate,
    )
    return within(slab, limits, (f"back:{key}", f"front:{key}"))


def _at_top(spec: RibSpec, depth: float) -> RibSpec:
    """*spec*, given at the base of a rib *depth* deep, as given at its top.

    Raises:
        RibError: the draft leaves no thickness there.
    """
    top = spec.thickness - 2 * depth * spec.rate
    if top < THINNEST:
        most = math.degrees(math.atan(spec.thickness / (2 * depth)))
        raise RibError(
            "rib_draft_too_steep",
            say.DRAFT_VANISHES.format(
                depth=depth,
                base=spec.thickness,
                most=most,
                least=2 * depth * spec.rate,
            ),
        )
    return replace(spec, thickness=top, at_base=False)


def _rib_leak(
    chain: _Chain,
    slab: Slab,
    cut: SlabCut,
    keep: set[int],
    spec: RibSpec,
    plane: Plane,
    body: BodyShape,
) -> Callable[[list[Face]], RibError]:
    """Why a rib runs out of the body: its line leaves it, or grows away from
    it, or hangs off its side, or else there is an opening under it."""

    def why(drawn: list[Face]) -> RibError:
        tops, far = list(drawn), cut_parts(slab.far_ends)
        for face, end in slab.extended:
            near = [
                f
                for f in cut_parts([face])
                if f.distance_to(end) <= KERNEL_LINEAR_TOL_MM
            ]
            if any(t.distance_to(f) <= KERNEL_LINEAR_TOL_MM for t in near for f in far):
                return RibError("rib_ends_open", say.ENDS_OPEN)
            tops += near
        one, other = spec.widths()
        inset = 0.01 * spec.thickness
        rows = [
            plane.z_dir * v for v in (one - inset, (one - other) / 2, inset - other)
        ]
        ends = [
            Edge.make_line(tip, tip + way * _run(tip, tops))
            for tip, way in (
                (chain.start, -chain.pieces[0].edge.tangent_at(0)),
                (chain.end, chain.pieces[-1].edge.tangent_at(1)),
            )
        ]
        edges = [*(piece.edge for piece in chain.pieces), *ends]
        along = (chain.end - chain.start).normalized()
        grow = along.cross(plane.z_dir) * (-1.0 if spec.flip else 1.0)
        columns = [[edge.translate(row) for edge in edges] for row in rows]
        found = BodyProbe(body).lands(columns, tops, grow)
        if not any(found):
            return RibError("rib_ends_open", say.ENDS_OPEN)
        if not all(found):
            return RibError("rib_misses_body", say.MISSES)
        return RibError("rib_opening", say.OPENING)

    def cut_parts(faces: Sequence[Face]) -> list[Face]:
        return [part for face in faces for i, part in cut.owners(face) if i in keep]

    return why


def _run(tip: Vector, tops: Sequence[Face]) -> float:
    """How far from *tip* the kept top reaches."""
    return max((Vector(*v) - tip).length for top in tops for v in top.vertices())


def _build_parallel(
    chains: Sequence[_Chain], spec: RibSpec, plane: Plane, body: BodyShape
) -> tuple[list[Solid], list[tuple[Face, str | None]]]:
    solids: list[Solid] = []
    names: list[tuple[Face, str | None]] = []
    given = spec
    for chain in chains:
        if given.at_base and given.draft:
            straight = replace(given, draft=0.0, at_base=False)
            whole, _ = _build_parallel([chain], straight, plane, body)
            grow = _growth(chain, spec, plane)
            ridge = _ridge([p.edge for p in chain.pieces], grow)
            spec = _at_top(given, _reach_along(whole, grow) - ridge)
        slab = _rib_slab(chain, spec, plane, body)
        cut = cut_slab(slab.solid, [body.wrapped])
        keep = cut.owned(slab.drawn)
        kept = _kept(
            slab, cut, keep, _rib_leak(chain, slab, cut, keep, spec, plane, body)
        )
        if not kept:
            raise RibError("rib_no_room", say.INSIDE)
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
    #: With draft, how the band widens with depth. ``outline`` is its top, empty
    #: when that is only a point.
    taper: Taper | None = None


@dataclass(frozen=True)
class _Slant:
    """A one-sided band's ends cut back on the inside of a sharp corner: by how
    much, at its start and its end (see :func:`_slants`)."""

    start: float = 0.0
    end: float = 0.0


#: A band whose ends are both square.
_SQUARE = _Slant()


def _slants(
    chain: _Chain, spec: RibSpec, plane: Plane, probe: BodyProbe
) -> list[_Slant]:
    """Where a one-sided chain turns by more than a right angle toward its own
    thickness, a square end would stick out through the other line's outer
    face. Each band there ends along the other line instead, unless the corner
    stands ON a wall that both lines leave: then the square ends are what joins
    it to the wall."""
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
            at = b.edge.position_at(0)
            legs = (at - into * width, at + out * width)
            if probe.on_surface(at) and not any(probe.touches(leg) for leg in legs):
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
            raise RibError("rib_line_unsupported", say.TOO_SHORT)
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
        taper=_band_taper(piece, spec, plane, slant) if spec.draft else None,
    )


def _band_taper(piece: _Piece, spec: RibSpec, plane: Plane, slant: _Slant) -> Taper:
    """How :func:`_band` widens. Its sides, in the outline's order: 0 left,
    1 right, 2 across the start, 3 across the end."""
    edge = piece.edge
    one, other = spec.widths()
    a, b = edge.position_at(0), edge.position_at(1)
    left = _left(edge.tangent_at(0), plane)
    if not _straight(piece):
        centre = edge.arc_center
        spoke = a - centre
        out = spoke.normalized()
        sense = left.dot(out)  # +1: the left is the outside, the arc clockwise
        rim = spoke.length
        axis = out.cross(edge.tangent_at(0)).normalized()

        def radii(extra: float) -> tuple[float, float]:
            return rim + sense * (one + extra), rim - sense * (other + extra)

        section = ArcSection(centre, axis, out, edge.length / rim, radii)
        inside = rim - (other if sense > 0 else one)
        return Taper(spec.rate, section, [], inside - THINNEST)
    along = edge.tangent_at(0).normalized()
    width = max(one, other)
    # A slanted end runs along the other line, so it is cut back in proportion.
    starts, ends = slant.start / width, slant.end / width
    on_left = one > 0

    def corners(extra: float) -> list[Vector]:
        wide = width + extra
        back, ahead = along * (starts * wide), along * -(ends * wide)
        up, down = left * (one + extra), left * -(other + extra)
        none = Vector()
        return [
            a + up + (back if on_left else none),
            b + up + (ahead if on_left else none),
            b,
            b + down + (none if on_left else ahead),
            a + down + (none if on_left else back),
            a,
        ]

    def square(extra: float) -> list[Vector]:
        at = corners(extra)
        return [at[0], at[1], at[3], at[4]]

    if not (starts or ends):
        return Taper(spec.rate, square, [0, 3, 1, 2])
    room = (edge.length - THINNEST) / (starts + ends) - width
    # An end that is square after all has its middle corner on a straight side.
    keep = [0, 1, *([2] if ends else []), 3, 4, *([5] if starts else [])]
    sides = [0, *([3, 3] if ends else [3]), 1, *([2, 2] if starts else [2])]
    return Taper(spec.rate, lambda e: [corners(e)[i] for i in keep], sides, room)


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
    if abs(turn) <= _SMOOTH_RAD or (width <= 0 and not spec.draft):
        return None
    sign = 1.0 if left else -1.0
    na, nb = _left(a, plane) * sign, _left(b, plane) * sign

    def corners(extra: float) -> list[Vector]:
        wide = width + extra
        tip = at + (na + nb) * (wide / (1.0 + na.dot(nb)))
        return [at, at + na * wide, tip, at + nb * wide]

    points = corners(0.0)
    name = "left" if left else "right"

    def label(piece: _Piece) -> str | None:
        straight = piece.edge.geom_type == GeomType.LINE
        return f"{name}:{piece.entity}" if straight else None

    return _Band(
        [Edge.make_line(points[i], points[(i + 1) % 4]) for i in range(4)]
        if width > 0
        else [],
        [None, label(into[1]), label(out[1]), None],
        at,
        Taper(spec.rate, corners, [0, 1, 2, 3]) if spec.draft else None,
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


def _web_slab(band: _Band, sweep: Vector, *, to_next: bool) -> Slab:
    if band.taper is not None:
        return _tapered_slab(band, band.taper, sweep, to_next=to_next)
    prism = Prism(band.outline, sweep)
    slab = Slab(prism.solid, drawn=[prism.first])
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


def _tapered_slab(band: _Band, taper: Taper, sweep: Vector, *, to_next: bool) -> Slab:
    """A drafted band's slab. One that would fold over itself short of *sweep*
    stops there, at a face no kept piece may own."""
    folds = sweep.length * taper.rate > taper.room
    if folds:
        if taper.room <= 0 or not to_next:
            raise RibError("rib_draft_too_steep", say.DRAFT_FOLDS)
        sweep = sweep * (taper.room / taper.rate / sweep.length)
    made = tapered(taper, sweep)
    slab = Slab(made.solid, drawn=[] if made.top is None else [made.top])
    slab.far_floor = [made.foot] if to_next else []
    slab.folded = [made.foot] if folds else []
    slab.by_side = made.sides
    slab.names = [] if made.top is None else [(made.top, "top")]
    if not to_next:
        slab.names.append((made.foot, "bottom"))
    slab.names += [
        (face, label)
        for index, label in enumerate(band.labels)
        if label is not None
        for face in made.sides.get(index, [])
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

    def touches(self, point: Vector) -> bool:
        """Whether *point* is one of its ends."""
        ends = (self.piece.edge.position_at(i) for i in (0, 1))
        return any((end - point).length <= PROFILE_WIRE_TOLERANCE for end in ends)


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


def _webs(
    chains: Sequence[_Chain], spec: RibSpec, plane: Plane, probe: BodyProbe
) -> list[_Web]:
    nodes: list[Vector] = []
    ends = [
        (_node(nodes, p.edge.position_at(0)), _node(nodes, p.edge.position_at(1)))
        for chain in chains
        for p in chain.pieces
    ]
    out: list[_Web] = []
    for chain in chains:
        last = len(chain.pieces) - 1
        slants = _slants(chain, spec, plane, probe)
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
) -> Slab:
    """The slab that carries a web straight on from ``end.at``."""
    one, other = spec.widths()
    if end.tail == "start":  # travelling out of the start is travelling backward
        one, other = other, one
    left = _left(end.outward, plane)

    def corners(extra: float) -> list[Vector]:
        near = (end.at + left * (one + extra), end.at - left * (other + extra))
        far = tuple(p + end.outward * reach for p in near)
        return [near[0], far[0], far[1], near[1]]

    points = corners(0.0)
    outline = [Edge.make_line(points[i], points[(i + 1) % 4]) for i in range(4)]
    taper = Taper(spec.rate, corners, [0, 1, 2, 3]) if spec.draft else None
    sides = ("left", "right") if end.tail == "end" else ("right", "left")
    tail = "" if _straight(end.piece) else f":{end.tail}"
    labels = [
        f"{sides[0]}:{end.piece.entity}{tail}",
        None,
        f"{sides[1]}:{end.piece.entity}{tail}",
        None,
    ]
    band = _Band(outline, labels, taper=taper)
    return _grown(band, 3, 1, sweep, to_next=spec.depth is None)


def _grown(band: _Band, seam: int, far: int, sweep: Vector, *, to_next: bool) -> Slab:
    """A slab that carries a web on across the outline edge *seam*, and must be
    closed off before the edge *far*."""
    slab = _web_slab(band, sweep, to_next=to_next)
    if band.taper is not None:
        slab.seam = slab.by_side[seam]
        slab.far_ends = slab.by_side[far]
        slab.extended = [(slab.drawn[0], band.outline[seam])]
        return slab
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

    def __init__(self, slab: Slab, web: Sequence[Solid]) -> None:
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
        cut = cut_slab(self._shape, [tool])
        keep = _carried_on(cut, self._roles["seam"], self._web)
        self.solids = [cut.solids[i] for i in sorted(keep)]
        self._roles = {
            name: [part for face in faces for i, part in cut.owners(face) if i in keep]
            for name, faces in self._roles.items()
        }
        self._hold()

    def _hold(self) -> None:
        held = TopoDS_Compound()
        builder = BRep_Builder()
        builder.MakeCompound(held)
        for solid in self.solids:
            builder.Add(held, solid.wrapped)
        self._shape = held

    def holding(self, point: Vector) -> int | None:
        """The piece that holds *point*, if any."""
        for index, solid in enumerate(self.solids):
            if solid.is_inside(point, KERNEL_LINEAR_TOL_MM):
                return index
        return None

    def carried_by(self, index: int, web: Mapping[int, Solid]) -> set[int]:
        """The pieces of *web* that the piece *index* carries on."""
        seams = [f for f in self._roles["seam"] if _owns(self.solids[index], f)]
        return {i for i, piece in web.items() if _on_any(seams, [piece])}

    def carry_on(self, web: Mapping[int, Solid]) -> None:
        """Keep only what carries on *web*: the pieces left of the first one."""
        self._web = list(web.values())
        for index in reversed(range(len(self.solids))):
            if not self.carried_by(index, web):
                self.drop(index)

    def drop(self, index: int) -> None:
        gone = self.solids.pop(index)
        self._roles = {
            name: [face for face in faces if not _owns(gone, face)]
            for name, faces in self._roles.items()
        }
        self._hold()

    def leaks(self) -> bool:
        far = self._roles["far_ends"] or self._roles["far_floor"]
        return bool(far) or self.emerged()

    def emerged(self) -> bool:
        """Whether the top comes back beyond what closed it off at the web."""
        return any(
            part.distance_to(seam) > KERNEL_LINEAR_TOL_MM
            for _, seam in self._slab.extended
            for part in self._roles["top"]
        )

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

    def passes_at_top(self, point: Vector) -> bool:
        """Whether the top itself runs from the web to *point* (just under it)."""
        here = Vertex(*point)
        return any(
            part.distance_to(seam) <= KERNEL_LINEAR_TOL_MM
            and part.distance_to(here) <= 2 * PROBE_IN
            for _, seam in self._slab.extended
            for part in self._roles["top"]
        )

    def closed(self, open_end: str | None = None) -> list[Solid]:
        """What is left, once none of it leaks. *open_end*: what it means here
        when the far end is reached, if not an opening in the body."""
        if open_end is not None and (self._roles["far_ends"] or self.emerged()):
            raise RibError("rib_ends_open", open_end)
        if self.leaks():
            raise RibError("rib_opening", say.OPENING)
        return self.solids


def _bounds(shape: TopoDS_Shape) -> Bnd_Box:
    box = Bnd_Box()
    BRepBndLib.Add_s(shape, box, False)
    return box


def _tools_from(
    at: Vector, slabs: Sequence[Slab], bounds: Sequence[Bnd_Box], skip: set[int]
) -> list[tuple[TopoDS_Shape, Bnd_Box]]:
    """Every web but those in *skip*, nearest to *at* first."""
    here = Bnd_Box(gp_Pnt(at.X, at.Y, at.Z), gp_Pnt(at.X, at.Y, at.Z))
    away: list[tuple[float, int]] = [
        (float(bounds[i].Distance(here)), i) for i in range(len(slabs)) if i not in skip
    ]
    return [(slabs[i].solid, bounds[i]) for _, i in sorted(away)]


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

    def grow(slab: Slab, carries: Sequence[Solid]) -> list[Solid]:
        growth = _Growth(slab, carries)
        growth.cut(body.wrapped)
        growth.cut_near(onto)
        names.extend(slab.names)
        return growth.closed(say.PARTLY)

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


def _inside_line(edge: Edge, spec: RibSpec, plane: Plane, sense: Vector) -> Edge:
    """*edge* moved just inside its web: off a one-sided web's edge and below
    its top, where the body is probed."""
    one, other = spec.widths()
    by = PROBE_IN * ((one > 0) - (other > 0))
    return _offset(edge, by, plane).translate(sense * PROBE_IN)


def _drop_far_side(
    end: _WebEnd,
    growth: _Growth,
    ray: Edge,
    web: "_Pieces",
    probe: BodyProbe,
    *,
    drafted: bool,
) -> set[int]:
    """A web stops at the first wall its line meets. What the run-on makes on
    the far side of it is dropped, unless it went round the wall, and the
    corners of the web it grew from are returned.

    Raises:
        RibError: the line was drawn to end on something the rib goes round, or
            it goes round only lower down, where its draft makes it wider.
    """
    far = far_side(ray, probe)
    index = None if far is None else growth.holding(far.point)
    if far is None or index is None:
        return set()
    carried = growth.carried_by(index, web.kept())
    if carried & web.held:
        if drafted and not growth.passes_at_top(far.point):
            raise RibError("rib_ends_open", say.DRAFT_ROUND)
        if far.lands and not growth.leaks():
            raise RibError("rib_ends_open", say.NARROW)
        return set()
    growth.drop(index)
    return carried


@dataclass
class _Pieces:
    """One band or mitre with the body cut away: the pieces that are kept, and
    those its line runs through."""

    slab: Slab
    cut: SlabCut
    keep: set[int]
    held: set[int] = field(default_factory=set[int])

    def kept(self) -> dict[int, Solid]:
        return {i: self.cut.solids[i] for i in sorted(self.keep)}

    def tops(self, index: int) -> list[Face]:
        return [f for d in self.slab.drawn for i, f in self.cut.owners(d) if i == index]


def _corner_strays(
    webs: Sequence[_Web],
    mitres: Sequence[_Band],
    pieces: Sequence[_Pieces],
    probe: BodyProbe,
    spec: RibSpec,
    up: Vector,
    sense: Vector,
) -> list[tuple[int, int]]:
    """The strays where lines meet in or on a wall: (band or mitre, piece)."""
    nodes: list[Vector] = []
    meeting: dict[int, list[int]] = {}
    for web in webs:
        for slot in (0, 1):
            if not web.free[slot]:
                node = _node(nodes, web.piece.edge.position_at(slot))
                meeting.setdefault(node, []).append(web.number)
    out: list[tuple[int, int]] = []
    for node, numbers in meeting.items():
        at = nodes[node]
        if not probe.touches(at + sense * PROBE_IN):
            continue
        corner = [
            len(webs) + i
            for i, mitre in enumerate(mitres)
            if (mitre.corner - at).length <= PROFILE_WIRE_TOLERANCE
        ]
        fixed = [pieces[n].cut.solids[i] for n in numbers for i in pieces[n].held]
        loose = {
            (n, i): solid
            for n in [*numbers, *corner]
            for i, solid in pieces[n].kept().items()
            if i not in pieces[n].held
        }
        out += strays_at_corner(at, up, fixed, loose, spec.thickness)
    return out


def _web_leak(
    piece: _Piece | None,
    tops: Sequence[Face],
    spec: RibSpec,
    plane: Plane,
    sense: Vector,
    probe: BodyProbe,
) -> RibError:
    """Why a web runs out at the bottom: through an opening, or because it (or a
    whole side of it) hangs off the body."""
    if piece is not None:
        one, other = spec.widths()
        columns = [
            [_offset(piece.edge, v, plane)]
            for v in (
                one - 0.01 * spec.thickness,
                (one - other) / 2,
                0.01 * spec.thickness - other,
            )
        ]
        if all(probe.lands(columns, tops, sense)):
            return RibError("rib_opening", say.OPENING)
    return RibError("rib_misses_body", say.MISSES)


def _sense(spec: RibSpec, plane: Plane) -> Vector:
    """The way a web grows."""
    return plane.z_dir * (1.0 if spec.flip else -1.0)


def _build_normal(
    chains: Sequence[_Chain], spec: RibSpec, plane: Plane, body: BodyShape
) -> tuple[list[Solid], list[tuple[Face, str | None]]]:
    sense = _sense(spec, plane)
    box = box_of(body, [piece.edge for chain in chains for piece in chain.pieces])
    if spec.depth is None:
        ahead = max((c - plane.origin).dot(sense) for c in corners_of(box))
        if ahead <= KERNEL_LINEAR_TOL_MM:
            raise RibError("rib_misses_body", say.MISSES)
        sweep = sense * (ahead + 1.0)
    else:
        sweep = sense * spec.depth
    to_next = spec.depth is None

    def slab_of(band: _Band) -> Slab:
        return _web_slab(band, sweep, to_next=to_next)

    probe = BodyProbe(body)
    # As drawn, each curve's whole band: what the other webs' ends stop at.
    mitres = [
        mitre
        for mitre in _mitres(chains, spec, plane)
        if mitre.taper is None or not is_sliver(mitre.taper, sweep.length)
    ]
    bands = [
        _band(piece, spec, plane, slant)
        for chain in chains
        for piece, slant in zip(
            chain.pieces, _slants(chain, spec, plane, probe), strict=True
        )
    ]
    webs = _webs(chains, spec, plane, probe)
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
            raise RibError("rib_line_unsupported", say.TOO_SHORT)
        edge = _part(web.piece.edge, cut_back[0], 1.0 - cut_back[1])
        slabs[web.number] = slab_of(
            _band(_Piece(edge, web.piece.entity), spec, plane, web.slant)
        )

    pieces: list[_Pieces] = []
    for slab in slabs:
        cut = cut_slab(slab.solid, [body.wrapped])
        keep = cut.owned(slab.drawn)
        if slab.by_side and len(pieces) >= len(webs):
            # A drafted corner may reach past a wall's end only lower down, and
            # with no thickness on that side it comes to a point at the line.
            beside = [
                pieces[web.number]
                for web in webs
                if web.touches(mitres[len(pieces) - len(webs)].corner)
            ]
            legs = [solid for leg in beside for solid in leg.kept().values()]
            keep |= _carried_on(cut, slab.by_side[0] + slab.by_side[3], legs)
        pieces.append(_Pieces(slab, cut, keep))
    if not any(part.keep for part in pieces):
        raise RibError("rib_no_room", say.INSIDE)
    if any(part.keep & part.cut.owned(part.slab.folded) for part in pieces):
        raise RibError("rib_draft_too_steep", say.DRAFT_FOLDS)
    for web in webs:
        line = _inside_line(web.piece.edge, spec, plane, sense)
        pieces[web.number].held = under_line(line, pieces[web.number].kept(), probe)

    solids: list[Solid] = []
    names: list[tuple[Face, str | None]] = []
    reach = 2.0 * diagonal_of(box) + 1.0
    # A web with nothing at all in its way, below or beside, is off the body.
    clear = [
        len(part.cut.solids) == 1
        and math.isclose(
            shape_volume(part.cut.solids[0]),
            shape_volume(Solid(part.slab.solid)),
            rel_tol=1e-9,
        )
        for part in pieces
    ]
    if to_next and any(clear):
        raise RibError("rib_misses_body", say.MISSES)

    # The ends that run on to a wall, and what comes out behind it.
    grown: list[tuple[_WebEnd, Slab, _Growth]] = []
    strays: list[tuple[int, int]] = []
    for end in ends:
        if end.landing is not None:
            continue
        slab = _extension(end, spec, plane, reach, sweep)
        growth = _Growth(slab, list(pieces[end.owner].kept().values()))
        growth.cut(body.wrapped)
        back = end.outward * PROBE_BACK
        ray = Edge.make_line(end.at - back, end.at + end.outward * reach)
        if end.tail == "start":  # as the line runs, so that left stays left
            ray = Edge.make_line(end.at + end.outward * reach, end.at - back)
        ray = _inside_line(ray, spec, plane, sense)
        if end.tail == "start":
            ray = Edge.make_line(ray.position_at(1), ray.position_at(0))
        web = pieces[end.owner]
        dropped = _drop_far_side(end, growth, ray, web, probe, drafted=spec.draft > 0)
        strays += [(end.owner, i) for i in dropped]
        grown.append((end, slab, growth))
    strays += _corner_strays(webs, mitres, pieces, probe, spec, plane.z_dir, sense)
    for number in sorted({n for n, _ in strays}):
        gone = {i for n, i in strays if n == number}
        pieces[number].keep -= gone
        # Nor does another web's end stop at them.
        cut = cut_slab(
            whole[number].solid,
            [pieces[number].cut.solids[i].wrapped for i in sorted(gone)],
        )
        whole[number] = replace(whole[number], solid=cut.maker.Shape())
        bounds[number] = _bounds(whole[number].solid)
        for end, _, growth in grown:
            if end.owner == number:
                growth.carry_on(pieces[number].kept())

    # A line that runs past the body is told so before anything is said of
    # leaks: its web leaks as well.
    for end, _, growth in grown:
        # A web that lands on this one stops at it, not the other way round.
        skip = {end.owner} | {
            e.owner for e in ends if e.landing and end.owner in e.landing.webs
        }
        growth.cut_near(_tools_from(end.at, whole, bounds, skip))
        if growth.runs_past():
            if clear[end.owner] and growth.untouched:
                raise RibError("rib_misses_body", say.MISSES)
            raise RibError("rib_ends_open", say.PAST)
    # A drafted run-on can close at its top on the very tip of another web and be
    # wide enough lower down to pass it. That web is carried on there as well.
    for end, _, growth in grown if spec.draft else ():
        if growth.emerged():
            beside = [s for e, _, g in grown if e.owner != end.owner for s in g.solids]
            growth.cut_near([(s.wrapped, _bounds(s.wrapped)) for s in beside])
    for number, part in enumerate(pieces):
        for index in sorted(part.keep & part.cut.owned(part.slab.far_floor)):
            piece = webs[number].piece if number < len(webs) else None
            raise _web_leak(piece, part.tops(index), spec, plane, sense, probe)
        solids += part.kept().values()
        names += part.slab.names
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
        web = list(pieces[end.owner].kept().values())
        made, labels = _land(end, onto, web, spec, plane, sweep, body)
        solids += made
        names += labels
    return solids, names


def _owns(solid: Solid, face: Face) -> bool:
    return any(f.wrapped.IsSame(face.wrapped) for f in solid.faces())


def _on_any(seams: Sequence[Face], web: Sequence[Solid]) -> bool:
    """Whether part of a seam lies on one of the *web*'s pieces."""
    inside = [
        Vertex(p.X(), p.Y(), p.Z())
        for part in seams
        for p in interior_points(part.wrapped)
    ]
    return any(s.distance_to(v) <= KERNEL_LINEAR_TOL_MM for s in web for v in inside)


def _carried_on(cut: SlabCut, seam: Sequence[Face], web: Sequence[Solid]) -> set[int]:
    """The pieces of an extension that continue the kept *web*: their part of
    the seam lies on it. (The slab also reaches below the body, where another
    part of the seam continues nothing.)"""
    return {
        index
        for face in seam
        for index, part in cut.owners(face)
        if _on_any([part], web)
    }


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
    if abs(gap) <= slack:
        return True
    # That rule reads a floor whose corners do not quite meet (a drafted,
    # rounded, shelled box) differently once the rib has cut it in two.
    common = common_volumes((whole, body, rib))
    return common is not None and abs(common[0] - common[1] - common[2]) <= slack


def _contact(contacts: Sequence[tuple[Edge, list[Face]]], body: BodyShape) -> str:
    """What to say of a joint along a line."""
    if any(
        body.distance_to(Vertex(*edge.position_at(0.5))) > KERNEL_LINEAR_TOL_MM
        for edge, _ in contacts
    ):
        return say.LINE_CONTACT
    flat = all(f.geom_type == GeomType.PLANE for _, about in contacts for f in about)
    return say.TOUCHES_WALL if flat else say.TOUCHES_BOSS


def _contacts(shape: TopoDS_Shape) -> list[tuple[Edge, list[Face]]]:
    """The faces about each edge of *shape* that does not have exactly two:
    where two walls touch along a line without joining. A seam edge counts twice
    on its one face, and a degenerate edge (a cone's tip) bounds nothing."""
    faces = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(shape, TopAbs_EDGE, TopAbs_FACE, faces)
    return [
        (
            Edge(TopoDS.Edge_s(faces.FindKey(i))),
            [Face(TopoDS.Face_s(f)) for f in faces.FindFromIndex(i)],
        )
        for i in range(1, faces.Extent() + 1)
        if faces.FindFromIndex(i).Extent() != 2
        and not BRep_Tool.Degenerated_s(TopoDS.Edge_s(faces.FindKey(i)))
    ]


def _united(solids: Sequence[Solid]) -> list[Solid]:
    """*solids* fused where they touch, in lump order."""
    if len(solids) == 1:
        return [clean_shape(solids[0])]
    fused = clean_shape(solids[0].fuse(*solids[1:]))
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
        raise RibError("rib_too_many_lines", say.TOO_MANY.format(count=len(pieces)))
    steep = spec.direction == "normal" and spec.draft > say.STEEP_DRAFT
    if steep and len(pieces) > say.MAX_STEEP_LINES:
        raise RibError(
            "rib_too_many_lines", say.TOO_MANY_STEEP.format(count=len(pieces))
        )
    chains, degrees = _chains(pieces, plane)
    if spec.direction == "parallel":
        if any(degree > 2 for degree in degrees):
            raise RibError(
                "rib_line_unsupported",
                "Three or more lines meet at one point. A rib in the sketch plane "
                "follows one line; to build crossing ribs, sketch them from above "
                "and grow them normal to the sketch.",
            )
        build = _build_parallel
    else:
        build = _build_normal
    try:
        if spec.at_base and spec.draft and spec.direction == "normal":
            # A web's lines share one top, so they share one depth.
            straight = replace(spec, draft=0.0, at_base=False)
            whole, _ = build(chains, straight, plane, body)
            sense = _sense(spec, plane)
            depth = _reach_along(whole, sense) - plane.origin.dot(sense)
            spec = _at_top(spec, depth)
        solids, names = build(chains, spec, plane, body)
    except RibError as exc:
        if not spec.draft:
            raise
        raise _about_draft(exc) from exc
    joined = _united(solids)
    if spec.draft and not all(solid.is_valid for solid in joined):
        raise BooleanError(
            "The drafted rib could not be joined into one clean solid. Change the "
            "draft angle or move the line slightly."
        )
    return RibTool(joined, names)


def _about_draft(exc: RibError) -> RibError:
    """A refusal, saying what the draft may have to do with it."""
    if exc.code == "rib_opening":
        return RibError(exc.code, say.DRAFT_OPENING)
    if exc.code in ("rib_misses_body", "rib_ends_open") and str(exc) != (
        say.DRAFT_ROUND
    ):
        return RibError(exc.code, str(exc) + say.DRAFT_WIDER)
    return exc


def join_rib(
    body: BodyShape, tools: Sequence[Solid], body_volume: float
) -> MeasuredBody:
    """Fuse the rib into *body*, checking the volume is exactly the sum.

    Raises:
        BooleanError: the fuse failed, or its volume is not body + rib.
        RibError: the rib touches the body along a line somewhere.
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
    # Not the volume's business: two solids that touch along an edge add up.
    contacts = _contacts(joined.shape.wrapped)
    if len(contacts) > len(_contacts(body.wrapped)):
        raise RibError("rib_line_contact", _contact(contacts, body))
    return joined
