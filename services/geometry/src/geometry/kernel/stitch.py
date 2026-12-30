"""Cut or fuse a tool that opens one flat face, or cut one that goes in at one and
out at another, clear of everything else, by stitching its walls in (RESEARCH §15d).

Most pockets, holes and bosses of a real part do exactly this, and nothing but
those faces change. :mod:`~geometry.kernel.local_boolean` already fuses only the
faces near the tool, but the face is the part's big one, with a wire for every
feature before, and the body it makes is then merged, checked and measured as a
whole. Here the tool meets the face WITHOUT its far wires, and the body is every
other face as it was, the face with one more wire, and the tool's walls.

WHAT MAKES IT EXACT. The tool must be clear, by a measured distance, of every face
but those it opens and of every edge of theirs. The body's shell is connected, so
nothing of the body can be inside the tool and out of reach of those faces. No piece
of the tool lies on both sides of the plane of one, so the plane cuts the tool at the
mouth and nowhere else: below every face opened the tool is in material, above one it
is in the open. What the tool adds or removes is then the
solid its walls and its mouth bound. That solid is checked closed and well oriented
by OCCT, and the new faces valid. Its volume is what the body's changes by.

WHAT TODAY'S PATH DOES BESIDES is a merge of the whole body's faces. It is skipped
because it would change nothing, which is asked of OCCT: for the body the first time
(a :class:`StitchedSolid` is known to be merged), for the walls every time.

CLEARANCE IS THE ONLY GUARD against a wall that crosses a face of the body it was
never fused with. The body that gives is closed and well oriented, each of its faces
is valid, and it encloses just the volume that was carried, so no later check can
tell. Nothing here may skip the distances :func:`_hosts` measures.

ONLY SIMPLE SHAPES: walls that are plane, cylinder or cone, round a mouth of lines
and conics. OCCT measures anything else (a spline outline, a ball) too loosely for the
carried volume to be held to its limit.

REFUSE, NEVER GUESS. Anything else is ``None`` and the caller goes the long way.

THE VOLUME IS CARRIED, not measured, so it is the check on all of this. It is
compared with a measurement before the body goes into a checkpoint, before anything
but another stitch works on it and before it is published (:func:`stitched_holds`). A
difference is a bug: it is logged, and the part is built without this module, now and
the next time (:class:`ShortPath`). The quick rule the guards measure with errs on some
flat faces with a round edge, and not by the same amount on the next body, up to 4e-7
of the volume. So where it finds a difference, the body and the one the stitches
started from are both measured as reported.
"""

# OCP ships no type stubs; everything below this line is checked as Unknown.
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

import os
from collections.abc import Generator, Sequence
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass

import structlog
from build123d import Solid
from OCP.BOPAlgo import BOPAlgo_Builder
from OCP.BOPTools import BOPTools_AlgoTools3D
from OCP.BRep import BRep_Builder, BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Curve, BRepAdaptor_Surface
from OCP.BRepExtrema import BRepExtrema_DistShapeShape
from OCP.BRepGProp import BRepGProp
from OCP.GeomAbs import GeomAbs_CurveType, GeomAbs_Plane, GeomAbs_SurfaceType
from OCP.gp import gp_Pln, gp_Pnt, gp_Pnt2d
from OCP.GProp import GProp_GProps
from OCP.ShapeAnalysis import ShapeAnalysis_ShapeTolerance
from OCP.ShapeUpgrade import ShapeUpgrade_UnifySameDomain
from OCP.TopAbs import (
    TopAbs_FORWARD,
    TopAbs_REVERSED,
    TopAbs_VERTEX,
    TopAbs_WIRE,
)
from OCP.TopExp import TopExp
from OCP.TopoDS import (
    TopoDS,
    TopoDS_Compound,
    TopoDS_Face,
    TopoDS_Shape,
    TopoDS_Shell,
    TopoDS_Solid,
)
from OCP.TopTools import TopTools_IndexedMapOfShape

from geometry.kernel.healing import faces_are_valid, shape_volume
from geometry.kernel.local_boolean import (
    LocalOperation,
    Refused,
    box_of,
    faces_of,
    images_of,
    only_solid,
    single_shell,
    sound_solid,
)
from geometry.kernel.properties import is_offset, volume_properties
from geometry.kernel.touched import children_of, on_one_surface
from geometry.kernel.types import BodyShape

_logger = structlog.get_logger(__name__)

#: How far (mm) the tool must stay from every face it does not open and every edge
#: of the one it does, besides the tolerances. Nearer goes the long way.
_CLEAR_MM = 1e-3

#: A point this near the face's plane is on it (``Precision::Confusion()``).
_ON_PLANE_MM = 1e-7

#: Two planes this parallel (radians) can be one.
_PARALLEL = 1e-6

#: How many flat faces a tool may open: a cut can go through.
_MOST_OPENED: dict[LocalOperation, int] = {"cut": 2, "fuse": 1}

#: How far a carried volume may be from the measured one: this share of the body's,
#: or this many mm^3 on a small one. Rounding alone stays far below.
_VOLUME_SHARE = 1e-9
_VOLUME_FLOOR_MM3 = 1e-6


#: What :func:`stitch` takes for a wall, and for an edge of the mouth.
_WALL_KINDS = frozenset(
    {
        GeomAbs_SurfaceType.GeomAbs_Plane,
        GeomAbs_SurfaceType.GeomAbs_Cylinder,
        GeomAbs_SurfaceType.GeomAbs_Cone,
    }
)
_RIM_KINDS = frozenset(
    {
        GeomAbs_CurveType.GeomAbs_Line,
        GeomAbs_CurveType.GeomAbs_Circle,
        GeomAbs_CurveType.GeomAbs_Ellipse,
        GeomAbs_CurveType.GeomAbs_Hyperbola,
        GeomAbs_CurveType.GeomAbs_Parabola,
    }
)


class StitchedSolid(Solid):
    """A body :func:`stitch` made: one shell, its faces merged, its flat faces'
    wires sound, and its volume carried. A fork keeps the class."""

    #: The last body before it that was measured or checked, that one's volume, and
    #: what the stitches since brought. ``None`` once it is checked, and on a fork.
    since: "_Since | None" = None


@dataclass(frozen=True)
class _Since:
    body: BodyShape
    volume: float
    gained: float


@dataclass
class ShortPath:
    """Whether one evaluation may stitch, and whether a stitched body turned out
    wrong, which makes everything built on it worthless."""

    allowed: bool = True
    broken: bool = False


_PATH: ContextVar[ShortPath | None] = ContextVar("loft_short_path", default=None)


class ShortPathBroken(Exception):
    """A stitched body is not what was carried: build the part the long way."""


def short_path_broken() -> bool:
    """:attr:`ShortPath.broken` of the evaluation this is called in."""
    path = _PATH.get()
    return path is not None and path.broken


def go_the_long_way() -> None:
    """Stitch nothing more in the evaluation this is called in."""
    path = _PATH.get()
    if path is not None:
        path.allowed = False


def short_path_closed() -> bool:
    """Whether the evaluation this is called in was told not to stitch."""
    path = _PATH.get()
    return path is not None and not path.allowed


@contextmanager
def short_path(*, allowed: bool = True) -> Generator[ShortPath]:
    """The scope of one evaluation, which reads :attr:`ShortPath.broken` after it."""
    path = ShortPath(allowed=allowed)
    token = _PATH.set(path)
    try:
        yield path
    finally:
        _PATH.reset(token)


def stitch_enabled() -> bool:
    """``LOFT_STITCH=0`` turns the short path off (A/B and rollback)."""
    path = _PATH.get()
    return (path is None or path.allowed) and os.environ.get("LOFT_STITCH", "1") != "0"


def _agree(a: float, b: float) -> bool:
    return abs(a - b) <= max(_VOLUME_FLOOR_MM3, _VOLUME_SHARE * abs(b))


def stitched_holds(body: BodyShape) -> bool:
    """Whether *body*, when stitched, measures what was carried for it. If not, the
    evaluation is marked broken."""
    if not isinstance(body, StitchedSolid) or body.since is None:
        return True
    since = body.since
    carried, measured = since.volume + since.gained, shape_volume(body)
    if not _agree(carried, measured):
        carried = volume_properties(since.body).volume + since.gained
        measured = volume_properties(body).volume
    if _agree(carried, measured):
        body.since = None
        return True
    _logger.error("stitched_volume_wrong", carried=carried, measured=measured)
    path = _PATH.get()
    if path is not None:
        path.broken = True
    return False


@dataclass(frozen=True)
class Stitched:
    """A stitched body, its carried volume, and the material that came or went."""

    body: StitchedSolid
    volume: float
    change: Solid


def stitch(
    body: BodyShape,
    tool: BodyShape,
    operation: LocalOperation,
    volume: float | None = None,
) -> Stitched | None:
    """*tool* cut from or fused into *body*, or ``None`` when this is not the plain
    case (module docstring). *volume* is *body*'s, when known. Never raises."""
    if not (isinstance(body, Solid) and isinstance(tool, Solid) and stitch_enabled()):
        return None
    if body.wrapped is None or tool.wrapped is None:
        return None
    try:
        shape, change = _stitch(body, tool, operation)
        gained = volume_properties(change).volume
        if not 0.0 < gained <= shape_volume(tool) * (1 + 1e-9) + _VOLUME_FLOOR_MM3:
            return None
        since = body.since if isinstance(body, StitchedSolid) else None
        if since is None:
            known = shape_volume(body) if volume is None else volume
            since = _Since(body, known, 0.0)
    except Exception:  # Refused, or OCCT: its failures are no stable taxonomy
        return None
    total = since.gained + (-gained if operation == "cut" else gained)
    made = StitchedSolid(shape)
    made.since = _Since(since.body, since.volume, total)
    return Stitched(made, since.volume + total, change)


def stitch_cuts(
    body: BodyShape, tools: Sequence[BodyShape], volume: float | None
) -> tuple[StitchedSolid, float] | None:
    """Every one of *tools* cut from *body* one after the other, or ``None`` when
    any of them is not the plain case (two that meet are not)."""
    done: Stitched | None = None
    for tool in tools:
        done = stitch(
            body if done is None else done.body,
            tool,
            "cut",
            volume if done is None else done.volume,
        )
        if done is None:
            return None
    return None if done is None else (done.body, done.volume)


def _tolerance(shape: TopoDS_Shape) -> float:
    return float(ShapeAnalysis_ShapeTolerance().Tolerance(shape, 1))


def _apart(a: TopoDS_Shape, b: TopoDS_Shape) -> float:
    """The distance between *a*, a solid with its inside, and *b*."""
    found = BRepExtrema_DistShapeShape(a, b)
    if not found.IsDone():
        raise Refused("no distance")
    return float(found.Value())


def _with_wires(face: TopoDS_Face, wires: Sequence[TopoDS_Shape]) -> TopoDS_Face:
    """*face* bounded by *wires*, each oriented as :func:`children_of` reads it."""
    made = TopoDS.Face_s(face.EmptyCopied())
    builder = BRep_Builder()
    for wire in wires:
        builder.Add(made, wire)
    return made


def _plane(face: TopoDS_Face) -> gp_Pln | None:
    surface = BRepAdaptor_Surface(face, False)
    return surface.Plane() if surface.GetType() == GeomAbs_Plane else None


def _surface_kind(face: TopoDS_Face) -> GeomAbs_SurfaceType:
    return BRepAdaptor_Surface(face, False).GetType()


def _edges(wires: Sequence[TopoDS_Shape]) -> list[tuple[int, int]]:
    return [(hash(e), int(e.Orientation())) for w in wires for e in children_of(w)]


def _merged(shape: TopoDS_Shape) -> bool:
    """Whether the face merge every boolean ends with would leave *shape* alone
    (OCCT then hands back the very same shape)."""
    upgrader = ShapeUpgrade_UnifySameDomain(shape, True, True, True)
    upgrader.AllowInternalEdges(False)
    upgrader.Build()
    return upgrader.Shape().IsSame(shape)


def _wires_are_sound(face: TopoDS_Face) -> bool:
    """One outline and holes in it, each running the right way round, and no edge
    used twice."""
    wires = children_of(face)
    if any(wire.ShapeType() != TopAbs_WIRE for wire in wires):
        return False
    used = [edge for edge, _ in _edges(wires)]
    if len(set(used)) != len(used):
        return False
    forward = TopoDS.Face_s(face.Oriented(TopAbs_FORWARD))
    areas: list[float] = []
    for wire in children_of(forward):
        props = GProp_GProps()
        BRepGProp.SurfaceProperties_s(_with_wires(forward, [wire]), props)
        areas.append(float(props.Mass()))
    return sum(area > 0 for area in areas) == 1 and max(areas) == max(map(abs, areas))


def _outline(wires: Sequence[TopoDS_Shape]) -> int:
    """The wire whose box is the largest: the others are holes in it."""
    sizes = [float(box_of(wire).SquareExtent()) for wire in wires]
    return sizes.index(max(sizes))


@dataclass(frozen=True)
class _Host:
    """A flat face the tool opens, and the same face with only its outline and the
    wires whose boxes the tool's meets."""

    index: int
    face: TopoDS_Face
    wires: list[TopoDS_Shape]
    near: list[TopoDS_Shape]
    small: TopoDS_Face
    plane: gp_Pln

    def above(self, point: gp_Pnt) -> float:
        """How far *point* is out of the face, on the side it looks to."""
        at, axis = self.plane.Location(), self.plane.Axis().Direction()
        off = (
            (point.X() - at.X()) * axis.X()
            + (point.Y() - at.Y()) * axis.Y()
            + (point.Z() - at.Z()) * axis.Z()
        )
        flipped = self.face.Orientation() == TopAbs_REVERSED
        return off if flipped != self.plane.Direct() else -off


def _hosts(
    faces: Sequence[TopoDS_Face], tool: TopoDS_Shape, clear: float, most: int
) -> list[_Host]:
    """The faces *tool* meets, every one of them flat and met away from its edges."""
    reach = box_of(tool)
    reach.Enlarge(clear)
    near = [i for i, face in enumerate(faces) if not box_of(face).IsOut(reach)]
    hosts: list[_Host] = []
    for index in near:
        face = faces[index]
        plane = _plane(face)
        if plane is None:
            raise Refused("a face near the tool is not flat")
        wires = children_of(face)
        outline = _outline(wires)
        close = [
            wire
            for i, wire in enumerate(wires)
            if i == outline or not box_of(wire).IsOut(reach)
        ]
        small = _with_wires(face, close)
        margin = clear + _tolerance(small)
        if len(near) > 1 and _apart(tool, small) > margin:
            continue
        for wire in close:
            for edge in children_of(wire):
                if not box_of(edge).IsOut(reach) and _apart(tool, edge) <= margin:
                    raise Refused("the tool meets an edge of the face")
        hosts.append(_Host(index, face, wires, close, small, plane))
        if len(hosts) > most:
            raise Refused("the tool opens too many faces")
    if not hosts:
        raise Refused("nothing near the tool")
    return hosts


def _opened(
    host: _Host, general: BOPAlgo_Builder
) -> tuple[TopoDS_Face, TopoDS_Face, TopoDS_Face]:
    """The host with its new wire, the same without its far wires, and the mouth
    that came out of it."""
    pieces = images_of(general, host.small)
    if pieces is None or len(pieces) != 2:
        raise Refused("not one mouth in the face")
    kept = set(_edges(host.near))
    around = [p for p in pieces if kept <= set(_edges(children_of(p)))]
    if len(around) != 1:
        raise Refused("an edge of the face was changed")
    big = around[0]
    mouth = pieces[1] if pieces[0] is big else pieces[0]
    if not on_one_surface(big, host.face):
        raise Refused("the face moved to another surface")
    fresh = [w for w in children_of(big) if not set(_edges([w])) & kept]
    rim = children_of(mouth)
    if len(fresh) != 1 or len(rim) != 1 or len(children_of(big)) != len(host.near) + 1:
        raise Refused("not one plain wire round the mouth")
    if {e for e, _ in _edges(fresh)} != {e for e, _ in _edges(rim)}:
        raise Refused("the wire is not the mouth's")
    whole = _with_wires(host.face, [*host.wires, fresh[0]])
    return whole, _with_wires(host.face, [*host.near, fresh[0]]), mouth


def _corners(face: TopoDS_Face) -> list[gp_Pnt]:
    found = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(face, TopAbs_VERTEX, found)
    return [
        BRep_Tool.Pnt_s(TopoDS.Vertex_s(found.FindKey(i)))
        for i in range(1, found.Extent() + 1)
    ]


def _walls(
    tool: TopoDS_Shape,
    operation: LocalOperation,
    hosts: Sequence[_Host],
    mouths: Sequence[TopoDS_Face],
    general: BOPAlgo_Builder,
    clear: float,
) -> list[TopoDS_Face]:
    """The pieces of *tool*'s faces that bound the new body, as the tool has them."""
    point, uv, context = gp_Pnt(), gp_Pnt2d(), general.Context()
    walls: list[TopoDS_Face] = []
    for face in faces_of(tool):
        pieces = images_of(general, face)
        if pieces is None:
            raise Refused("a face of the tool is gone")
        shared = [p for p in pieces if any(p.IsSame(mouth) for mouth in mouths)]
        plane = _plane(face)
        for host in hosts:
            if (
                plane is not None
                and plane.Axis().Direction().Crossed
                and plane.Axis()
                .Direction()
                .IsParallel(host.plane.Axis().Direction(), _PARALLEL)
                and host.plane.Distance(plane.Location()) <= clear
                and not (len(pieces) == 1 and shared)
            ):
                raise Refused("a face of the tool in the plane of the face")
        for piece in pieces:
            if any(piece is one for one in shared):
                continue
            if BOPTools_AlgoTools3D.PointInFace_s(piece, point, uv, context) != 0:
                raise Refused("no interior point")
            heights = [host.above(point) for host in hosts]
            if min(map(abs, heights)) <= _ON_PLANE_MM:
                raise Refused("a wall in the plane of the face")
            for corner in _corners(piece):
                for host, height in zip(hosts, heights, strict=True):
                    if host.above(corner) * height < 0 and (
                        abs(host.above(corner)) > clear
                    ):
                        raise Refused("a wall on both sides of the face")
            below = all(height < 0 for height in heights)
            if below == (operation == "cut"):
                walls.append(piece)
    if not walls:
        raise Refused("the tool only touches the face")
    return walls


def _stitch(
    body: Solid, tool: Solid, operation: LocalOperation
) -> tuple[TopoDS_Solid, Solid]:
    whole, cutter = only_solid(body.wrapped), only_solid(tool.wrapped)
    if whole is None or cutter is None:
        raise Refused("not one solid")
    shell = single_shell(whole)
    if shell is None or single_shell(cutter) is None:
        raise Refused("not one shell")
    if any(_surface_kind(face) not in _WALL_KINDS for face in faces_of(cutter)):
        raise Refused("a wall that is not plane, cylinder or cone")
    faces = faces_of(shell)
    clear = _CLEAR_MM + _tolerance(cutter)
    hosts = _hosts(faces, cutter, clear, _MOST_OPENED[operation])
    if not isinstance(body, StitchedSolid) and not (
        all(_wires_are_sound(f) for f in faces if _plane(f) is not None)
        and _merged(whole)
    ):
        raise Refused("a body the long way would tidy")
    if not isinstance(body, StitchedSolid) and any(map(is_offset, body.faces())):
        raise Refused("a body that is slow to measure")

    builder = BRep_Builder()
    near = TopoDS_Compound()
    builder.MakeCompound(near)
    for host in hosts:
        builder.Add(near, host.small)
    general = BOPAlgo_Builder()
    general.AddArgument(near)
    general.AddArgument(cutter)
    general.SetRunParallel(False)
    general.Perform()
    if general.HasErrors() or general.HasWarnings():
        raise Refused("the General Fuse failed")

    opened = [_opened(host, general) for host in hosts]
    mouths = [mouth for _, _, mouth in opened]
    if any(
        BRepAdaptor_Curve(TopoDS.Edge_s(edge)).GetType() not in _RIM_KINDS
        for mouth in mouths
        for wire in children_of(mouth)
        for edge in children_of(wire)
    ):
        raise Refused("a rim that is not lines and conics")
    walls = _walls(cutter, operation, hosts, mouths, general, clear)
    if operation == "cut":
        change = sound_solid(builder, [*mouths, *walls], one_piece=True)
        new = [TopoDS.Face_s(wall.Reversed()) for wall in walls]
    else:
        lids = [TopoDS.Face_s(mouth.Reversed()) for mouth in mouths]
        change = sound_solid(builder, [*lids, *walls], one_piece=True)
        new = walls
    if not _merged(change):
        raise Refused("walls the long way would merge")
    checked = [small for _, small, _ in opened]
    if not faces_are_valid([*checked, *new]):
        raise Refused("a new face is not valid")

    made = TopoDS_Shell()
    builder.MakeShell(made)
    openings = {
        host.index: open_ for host, (open_, _, _) in zip(hosts, opened, strict=True)
    }
    for face in [openings.get(i, face) for i, face in enumerate(faces)] + new:
        builder.Add(made, face)
    made.Closed(True)
    solid = TopoDS_Solid()
    builder.MakeSolid(solid)
    builder.Add(solid, made)
    return solid, Solid(change)
