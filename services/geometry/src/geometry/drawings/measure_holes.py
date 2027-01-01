"""Hole callouts: measure a hole's diameter, depth / THRU and count off the body.

DRAWINGS-DRAFTER (benchmark 2026-12 item 8: "no hole callouts"). A callout is
what SolidWorks' Hole Callout, Fusion's hole note and Onshape's hole callout
stamp beside a hole: ``4X Ø9 THRU``. The user picks one RIM of the hole; this
module finds the bore that rim bounds and reads the callout off the current
body, so it follows every model edit.

A callout NEVER GUESSES. Every fact is proven on the solid, or the hole is
refused (:class:`HoleNotReadableError`, the sheet's "dimension it by hand"):

* **One volumetric proof** (:class:`_Void`). A solid cylinder just inside the
  wall (:data:`_WALL_CLEARANCE_MM`) and longer than the body is intersected with
  the body; a stretch of the bore is empty when no piece of that intersection
  reaches into it. It sees anything that stands in the bore, wherever it is
  across the section: a step, a lip, a bar, a web.
* **The bore.** The concave cylindrical faces of one radius on one axis line,
  joined where the cylinder between them is empty (a seam or a cross bore splits
  a wall, not a hole; two pockets with a web between are two). It is a hole only
  when, at some station along it, the wall goes all the way round but for a
  keyway-sized gap (:data:`_MAX_GAP_DEG`). The end of a slot, the corner of a
  window and a D-bore are arcs, never holes: not read and not counted.
* **THRU**: the cylinder is empty along the bore and out past the body both ways.
* **DEEP**: it is empty along the bore and out one way, from a plain flat mouth,
  and every edge of the wall at the other end meets the same kind of bottom: a
  flat floor or step facing back up the bore, a drill point (a coaxial cone to
  its apex, or one whose Hole feature has a drill point that came out of the far
  side; the depth is to the shoulder, as SolidWorks and Fusion call it out)
  or a corner fillet (a coaxial torus) into a flat floor (depth to the floor).
* **The count**: the holes of the same radius on a parallel axis proven to read
  the same WHOLE callout, recess included. If a same-size hole cannot be read,
  differs only in a recess no Hole feature describes, or has been broken by an
  edge or another cut (:func:`_was_a_hole`), the count is unknown
  and the callout is refused: never a low or a high count.

A hole made by a Hole feature reads the FEATURE's own Ø, depth and type (the
SolidWorks Hole Wizard callout reads the feature, not the geometry: a
counterbored blind hole's depth is from the placement face), but only while the
geometry agrees. A later feature that changed the hole is refused, never printed
from stale parameters. A hole drilled "To" picked geometry has no typed depth, so
its depth is measured, from the placement face. Holes made by cuts or revolves fall
back to the geometry.

A circle that bounds no concave cylinder (a boss, a fillet's rim, a sketch arc
edge) is the typed ``dimension_wrong_type``: a callout on a boss would be a
wrong instruction to a machinist.
"""

# The OCP wheel ships no type stubs; scope the relaxation to this file.
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false

from __future__ import annotations

import math
import re
import uuid
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from itertools import pairwise

from build123d import Compound, Edge, Face, GeomType, Plane, Solid, Vector
from loft_wire.drawings import HoleCallout
from loft_wire.features import EvaluatedFeatureInput, HoleFeature
from loft_wire.hole_params import (
    HoleCounterbore,
    HoleCountersink,
    HoleParamsV1,
    HoleSimple,
)
from OCP.Bnd import Bnd_Box
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.BRepAlgoAPI import BRepAlgoAPI_Common
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepTools import BRepTools
from OCP.BRepTopAdaptor import BRepTopAdaptor_FClass2d
from OCP.ElSLib import ElSLib
from OCP.gp import gp_Pnt, gp_Pnt2d
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE, TopAbs_IN, TopAbs_ON
from OCP.TopExp import TopExp
from OCP.TopoDS import TopoDS
from OCP.TopTools import (
    TopTools_IndexedDataMapOfShapeListOfShape,
    TopTools_IndexedMapOfShape,
    TopTools_ListOfShape,
)

from geometry.kernel.faces import base_face_name
from geometry.kernel.occt_lists import items_of
from geometry.kernel.types import BodyShape

#: Two bores are the same size / on the same line within this (mm) — the kernel
#: linear tolerance twin used by the drawing anchors.
_SAME_MM = 1e-6
#: Two axes are parallel when the sine of the angle between them is under this.
_PARALLEL_SIN = 1e-7
#: Positions along an axis agree within this (mm): the linear tolerance of the
#: booleans that made the faces.
_TOUCH_MM = 1e-4
#: Two holes are twins (counted together) when their radii agree within
#: ``_TOUCH_MM`` and their axes are parallel within this sine: imported parts carry
#: that much rounding, and leaving such a twin out would print a low count.
_TWIN_SIN = 1e-4
#: How far inside the wall the proving cylinder runs (mm): it must not graze the
#: wall itself. It is also the largest lip or step the proof cannot see, so it is
#: the last place a drawing prints. A bore under Ø1 uses the same fraction of its
#: radius instead (:func:`_clearance`).
_WALL_CLEARANCE_MM = 0.01
_WALL_CLEARANCE_FRACTION = 0.02
#: The widest gap in a hole's wall, and the least wall there must be, at the
#: station that proves it a hole. A DIN 6885 / ANSI B17.1 keyway spans at most
#: about 45 degrees of its bore, and two of them leave 270; a slot's end is a 180
#: degree arc and a window's corner 90.
_MAX_GAP_DEG = 60
_MIN_WALL_DEG = 265
#: A same-size arc that goes further round than a slot's end (half a turn, plus this
#: many degrees of slack) was a whole hole before an edge or another cut broke it:
#: the count cannot be read past it. A hole whose centre is within about 0.03 mm of
#: the edge it breaks (at 6 mm diameter) is a half-round notch by this rule.
_HALF_TURN_SLACK_DEG = 1
#: Two walls meet at a crease when the sine between their normals is over this. A
#: slot's end and a rounded corner run into their neighbours tangentially.
_CREASE_SIN = 0.02
#: The wall is looked up every this many degrees round a station.
_STATION_STEP_DEG = 2

_V = tuple[float, float, float]

#: A Hole feature's bore wall: ``<feature id>:hole:<instance>:wall``, at the end
#: of a pattern / mirror copy's ``<copy id>:<label>:<source name>`` chain. Read on
#: names without their split suffix (:func:`_unsplit`), as every name here is.
_HOLE_WALL = re.compile(
    r"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):hole:\d+:wall$"
)
#: A Hole feature's counterbore wall or countersink cone (the recess at the face).
_HOLE_RECESS = re.compile(
    r"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):hole:\d+:"
    r"(cbore_wall|csink_cone)$"
)


#: The part's Hole features by id: what a Hole-made bore's callout reads.
HoleFeatures = Mapping[uuid.UUID, HoleParamsV1]


def hole_features(
    features: Sequence[EvaluatedFeatureInput],
) -> dict[uuid.UUID, HoleParamsV1]:
    """The Hole features of an evaluated tree, by id."""
    return {
        item.id: item.feature.params
        for item in features
        if isinstance(item.feature, HoleFeature)
    }


class NotAHoleError(ValueError):
    """The picked circle bounds no concave cylinder, so there is no hole to call out."""


class HoleNotReadableError(ValueError):
    """The picked rim bounds a hole whose callout cannot be PROVEN off the body
    (an exit that is neither open nor closed by a recognised bottom, a mouth with
    a recess, a Hole feature a later edit changed). Refused, never guessed."""


@dataclass(frozen=True)
class _Bore:
    origin: _V  # a point on the axis
    direction: _V  # unit axis
    radius: float
    t_min: float  # axial extent, measured from `origin` along `direction`
    t_max: float
    walls: tuple[int, ...] = ()  # indices into the body's face list


@dataclass(frozen=True)
class _Reading:
    thru: bool
    depth: float | None
    recess: HoleCounterbore | HoleCountersink | None
    #: The coaxial steps past each end (:func:`_steps`), and whether a Hole feature
    #: vouches for the recess: what tells two equal-looking holes apart.
    steps: tuple[tuple[_Step, ...], tuple[_Step, ...]]
    described: bool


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


def _norm(a: _V) -> float:
    return math.sqrt(_dot(a, a))


def _at(o: _V, d: _V, t: float) -> _V:
    return (o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t)


def _v(p: Vector) -> _V:
    return (p.X, p.Y, p.Z)


def _same_line(o1: _V, d1: _V, o2: _V, d2: _V) -> bool:
    if _norm(_cross(d1, d2)) > _PARALLEL_SIN:
        return False
    return _norm(_cross(_sub(o2, o1), d1)) <= _SAME_MM


def _axis_of(face: Face) -> tuple[_V, _V, float] | None:
    """The axis (origin, unit direction) and radius-like size of a cylinder,
    cone or torus face; ``None`` for any other surface."""
    surface = BRepAdaptor_Surface(face.wrapped)
    if face.geom_type == GeomType.CYLINDER:
        prim, size = surface.Cylinder(), surface.Cylinder().Radius()
    elif face.geom_type == GeomType.CONE:
        prim, size = surface.Cone(), 0.0
    elif face.geom_type == GeomType.TORUS:
        prim, size = surface.Torus(), surface.Torus().MajorRadius()
    else:
        return None
    loc, d = prim.Axis().Location(), prim.Axis().Direction()
    return (loc.X(), loc.Y(), loc.Z()), (d.X(), d.Y(), d.Z()), size


def _plane_normal(face: Face) -> _V | None:
    if face.geom_type != GeomType.PLANE:
        return None
    d = BRepAdaptor_Surface(face.wrapped).Plane().Axis().Direction()
    return (d.X(), d.Y(), d.Z())


def _is_concave(face: Face, origin: _V, direction: _V) -> bool:
    """A hole's wall faces its own axis: the outward normal points at the axis."""
    pt = _v(face.center())
    n = _v(face.normal_at(face.center()))
    foot = _at(origin, direction, _dot(_sub(pt, origin), direction))
    return _dot(n, _sub(foot, pt)) > 0.0


def _edge_ts(edge: Edge, origin: _V, direction: _V) -> list[float]:
    """Axial positions of five points along *edge* (both ends included)."""
    return [
        _dot(_sub(_v(edge.position_at(u)), origin), direction)
        for u in (0.0, 0.25, 0.5, 0.75, 1.0)
    ]


@dataclass(frozen=True)
class _Void:
    """What stands in the way of one bore line: the axial extents of the pieces of
    the body inside the proving cylinder. Empty where no piece reaches."""

    pieces: tuple[tuple[float, float], ...]

    def empty(self, lo: float, hi: float) -> bool:
        """Is the proving cylinder clear of the body from *lo* to *hi*?"""
        return not any(
            a < hi - _TOUCH_MM and b > lo + _TOUCH_MM for a, b in self.pieces
        )


def _clearance(radius: float) -> float:
    return min(_WALL_CLEARANCE_MM, _WALL_CLEARANCE_FRACTION * radius)


@dataclass
class _Body:
    """The body with its face list and what the count asks of each face, kept: a
    plate of a hundred holes asks about its top face a hundred times."""

    shape: BodyShape
    faces: list[Face] = field(default_factory=list)
    _index: TopTools_IndexedMapOfShape = field(
        default_factory=TopTools_IndexedMapOfShape
    )
    _edge_faces: TopTools_IndexedDataMapOfShapeListOfShape = field(
        default_factory=TopTools_IndexedDataMapOfShapeListOfShape
    )
    _beside: dict[int, set[int]] = field(default_factory=dict[int, set[int]])
    _axes: dict[int, tuple[_V, _V, float] | None] = field(
        default_factory=dict[int, tuple[_V, _V, float] | None]
    )
    _normals: dict[int, _V | None] = field(default_factory=dict[int, _V | None])

    def __post_init__(self) -> None:
        self.faces = self.shape.faces()
        TopExp.MapShapes_s(self.shape.wrapped, TopAbs_FACE, self._index)
        TopExp.MapShapesAndAncestors_s(
            self.shape.wrapped, TopAbs_EDGE, TopAbs_FACE, self._edge_faces
        )
        self._order = {
            self._index.FindIndex(f.wrapped): i for i, f in enumerate(self.faces)
        }

    def faces_across(self, edge: Edge) -> list[int]:
        """The faces (indices) that bound *edge*."""
        if not self._edge_faces.Contains(edge.wrapped):
            return []
        out: list[int] = []
        for shape in items_of(self._edge_faces.FindFromKey(edge.wrapped)):
            index = self._order.get(self._index.FindIndex(shape))
            if index is not None and index not in out:
                out.append(index)
        return out

    def neighbours(self, faces: Sequence[int]) -> set[int]:
        """Faces sharing an edge with any of *faces* (excluding them)."""
        out: set[int] = set()
        for i in faces:
            if i not in self._beside:
                self._beside[i] = {
                    j for e in self.faces[i].edges() for j in self.faces_across(e)
                }
            out |= self._beside[i]
        return out - set(faces)

    def axis(self, i: int) -> tuple[_V, _V, float] | None:
        """:func:`_axis_of` face *i*, once."""
        if i not in self._axes:
            self._axes[i] = _axis_of(self.faces[i])
        return self._axes[i]

    def normal(self, i: int) -> _V | None:
        """:func:`_plane_normal` of face *i*, once."""
        if i not in self._normals:
            self._normals[i] = _plane_normal(self.faces[i])
        return self._normals[i]

    def voids(self, lines: Sequence[_Bore]) -> list[_Void]:
        """THE proof every callout rests on, for each of *lines* (axis + radius):
        the body intersected with a solid cylinder just inside the wall, running
        out past the body both ways. All the lines go through one boolean, so a
        plate of a hundred holes costs about what one hole does.

        A failed boolean proves nothing: refused."""
        box = self.shape.bounding_box()
        cylinders = TopTools_ListOfShape()
        frames: list[tuple[_Bore, float, Plane]] = []
        for line in lines:
            r = line.radius - _clearance(line.radius)
            reach = (
                _norm(_sub(_v(box.max), _v(box.min)))
                + _norm(_sub(_v(box.center()), line.origin))
                + 1.0
            )
            start = _at(line.origin, line.direction, -reach)
            base = Plane(origin=Vector(*start), z_dir=Vector(*line.direction))
            cylinders.Append(Solid.make_cylinder(r, 2.0 * reach, base).wrapped)
            frames.append((line, r, Plane(line.origin, z_dir=line.direction)))
        solids = TopTools_ListOfShape()
        for solid in self.shape.solids():
            solids.Append(solid.wrapped)
        op = BRepAlgoAPI_Common()
        op.SetArguments(cylinders)
        op.SetTools(solids)
        op.Build()
        if not op.IsDone() or op.Shape().IsNull():
            raise HoleNotReadableError(
                "This hole could not be checked against the part. Dimension it by hand."
            )
        found: list[list[tuple[float, float]]] = [[] for _ in lines]
        common = op.Shape()
        for piece in Compound(common).solids():
            # A piece lies in a (convex) cylinder, so its centre does too: it
            # blocks every line whose cylinder holds that centre.
            centre = _v(piece.center())
            for k, (line, r, frame) in enumerate(frames):
                away = _norm(_cross(_sub(centre, line.origin), line.direction))
                if away <= r + _TOUCH_MM:
                    extent = Bnd_Box()
                    local = frame.to_local_coords(piece)
                    BRepBndLib.AddOptimal_s(local.wrapped, extent, False, False)
                    _, _, lo, _, _, hi = extent.Get()
                    found[k].append((lo, hi))
        return [_Void(tuple(sorted(pieces))) for pieces in found]


def _walls(body: _Body, radius: float) -> list[list[_Bore]]:
    """The body's concave cylindrical faces of *radius*, one group per axis line,
    each expressed along its group's first axis."""
    groups: list[list[_Bore]] = []
    for index, face in enumerate(body.faces):
        if face.geom_type != GeomType.CYLINDER:
            continue
        axis = body.axis(index)
        assert axis is not None
        origin, direction, size = axis
        if abs(size - radius) > _TOUCH_MM or not _is_concave(face, origin, direction):
            continue
        # The V parameter of a cylinder runs along its own axis from its own
        # location, so the UV bounds are the face's exact axial extent.
        _, _, v_min, v_max = BRepTools.UVBounds_s(TopoDS.Face_s(face.wrapped))
        for group in groups:
            head = group[0]
            if _same_line(head.origin, head.direction, origin, direction):
                shift = _dot(_sub(origin, head.origin), head.direction)
                sense = 1.0 if _dot(direction, head.direction) > 0 else -1.0
                ends = shift + sense * v_min, shift + sense * v_max
                group.append(
                    _Bore(
                        head.origin,
                        head.direction,
                        size,
                        min(ends),
                        max(ends),
                        (index,),
                    )
                )
                break
        else:
            groups.append([_Bore(origin, direction, size, v_min, v_max, (index,))])
    return groups


def _holes(body: _Body, radius: float) -> tuple[list[tuple[_Bore, _Void]], list[_Bore]]:
    """The body's holes of *radius* with what stands in their way, and the walls
    of that radius that are only arcs (a slot's end, a window's corner)."""
    groups = _walls(body, radius)
    # An axis whose walls never close, taken together, is an arc: it needs no proof.
    whole = [
        g for g in groups if any(_goes_round(body, g, t) for t in _stations(body, g))
    ]
    arcs = [wall for g in groups if g not in whole for wall in g]
    holes: list[tuple[_Bore, _Void]] = []
    if not whole:
        return holes, arcs
    for group, void in zip(whole, body.voids([g[0] for g in whole]), strict=True):
        spans = sorted(group, key=lambda w: (w.t_min, w.t_max))
        runs = [[spans[0]]]
        for wall in spans[1:]:
            top = max(w.t_max for w in runs[-1])
            if wall.t_min <= top + _TOUCH_MM or void.empty(top, wall.t_min):
                runs[-1].append(wall)
            else:
                runs.append([wall])
        for run in runs:
            if any(_goes_round(body, run, t) for t in _stations(body, run)):
                bore = _Bore(
                    run[0].origin,
                    run[0].direction,
                    run[0].radius,
                    min(w.t_min for w in run),
                    max(w.t_max for w in run),
                    tuple(i for w in run for i in w.walls),
                )
                holes.append((bore, void))
            else:
                arcs.extend(run)
    return holes, arcs


def _stations(body: _Body, walls: Sequence[_Bore]) -> list[float]:
    """One axial position inside every stretch where the wall's outline cannot
    change: midway between consecutive edge positions, widest stretch first."""
    line = walls[0]
    marks = sorted(
        {
            round(t, 6)
            for wall in walls
            for i in wall.walls
            for edge in body.faces[i].edges()
            for t in _edge_ts(edge, line.origin, line.direction)
        }
    )
    gaps = [(b - a, (a + b) / 2.0) for a, b in pairwise(marks)]
    return [mid for gap, mid in sorted(gaps, reverse=True) if gap > _TOUCH_MM]


def _unsplit(name: str | None) -> str | None:
    """*name* as it was before a later cut split its face. A slot across a hole
    leaves pieces named ``...:hole:3:wall/<digest>``; each is still that wall. A
    copy of a split face that is split again carries two suffixes."""
    while name is not None and (base := base_face_name(name)) != name:
        name = base
    return name


def _was_a_hole(
    body: _Body,
    arc: _Bore,
    arcs: Sequence[_Bore],
    face_names: Sequence[str | None] | None,
) -> bool:
    """Is *arc*, a wall that no longer goes round, what is left of a hole? Such a
    hole is on the drawing's drill list but cannot be read. It is one when

    * a Hole feature drilled it (its name says so);
    * it goes more than half way round (a hole that breaks an edge, or two that
      overlap: each keeps more than half);
    * another arc stands across its own axis from it: a slot split one hole; or
    * it meets another arc of its own size at a crease: three or more overlapping
      holes can leave each other less than half, but only a cut makes that crease.

    A hole broken past its centre by anything else leaves what a half-round notch
    leaves, and is read as one."""
    named = face_names if face_names and len(face_names) == len(body.faces) else None
    for i in arc.walls:
        name = None if named is None else named[i]
        if name is not None and _HOLE_WALL.search(name):
            return True
        if name is not None and _HOLE_RECESS.search(name):
            return False  # part of its own hole's callout
    line = [
        a for a in arcs if _same_line(a.origin, a.direction, arc.origin, arc.direction)
    ]
    for t in _stations(body, [arc]):
        on = _wall_at(body, line, t, 0.5)
        if sum(on) * 0.5 > 180 + _HALF_TURN_SLACK_DEG or _pieces(on) > 1:
            return True
    others = {i for a in arcs if a not in line for i in a.walls}
    return any(
        _creased(body, edge, i, j)
        for i in arc.walls
        for edge in body.faces[i].edges()
        for j in body.faces_across(edge)
        if j in others
    )


def _pieces(on: Sequence[bool]) -> int:
    """How many separate stretches of wall a station crosses. One missed sample
    is a seam between two faces, not a gap."""
    return sum(on[k] and not on[k - 1] and not on[k - 2] for k in range(len(on)))


def _creased(body: _Body, edge: Edge, i: int, j: int) -> bool:
    at = edge.position_at(0.5)
    a, b = (_v(body.faces[k].normal_at(at)) for k in (i, j))
    return _norm(_cross(a, b)) > _CREASE_SIN or _dot(a, b) < 0.0


def _goes_round(body: _Body, walls: Sequence[_Bore], t: float) -> bool:
    """Does the wall go all the way round the axis at *t*, but for keyway-sized
    gaps (:data:`_MAX_GAP_DEG`, :data:`_MIN_WALL_DEG`)?"""
    on = _wall_at(body, walls, t, _STATION_STEP_DEG)
    if sum(on) * _STATION_STEP_DEG < _MIN_WALL_DEG:
        return False
    gap = longest = 0
    for here in on + on:  # twice round: a gap may straddle the start
        gap = 0 if here else gap + 1
        longest = max(longest, gap)
    return longest * _STATION_STEP_DEG <= _MAX_GAP_DEG


def _wall_at(
    body: _Body, walls: Sequence[_Bore], t: float, step_deg: float
) -> list[bool]:
    """Is there wall at *t*, every *step_deg* round the axis?"""
    line = walls[0]
    faces = [
        _classifier(body.faces[i])
        for wall in walls
        if wall.t_min - _TOUCH_MM <= t <= wall.t_max + _TOUCH_MM
        for i in wall.walls
    ]
    if not faces:
        return []
    frame = Plane(line.origin, z_dir=line.direction)
    u, w = _v(frame.x_dir), _v(frame.y_dir)
    centre = _at(line.origin, line.direction, t)
    on: list[bool] = []
    for step in range(round(360 / step_deg)):
        angle = math.radians(step * step_deg)
        c, s = line.radius * math.cos(angle), line.radius * math.sin(angle)
        point = (
            centre[0] + u[0] * c + w[0] * s,
            centre[1] + u[1] * c + w[1] * s,
            centre[2] + u[2] * c + w[2] * s,
        )
        on.append(any(holds(point) for holds in faces))
    return on


def _classifier(face: Face) -> Callable[[_V], bool]:
    """Is a point of the cylinder on *face*?"""
    cylinder = BRepAdaptor_Surface(face.wrapped).Cylinder()
    inside = BRepTopAdaptor_FClass2d(TopoDS.Face_s(face.wrapped), 1e-7)

    def holds(point: _V) -> bool:
        uv = ElSLib.Parameters_s(cylinder, gp_Pnt(*point))
        state = inside.Perform(gp_Pnt2d(*uv), True)
        return state in (TopAbs_IN, TopAbs_ON)

    return holds


def _along_axis(edge: Edge, bore: _Bore) -> bool:
    """A straight wall edge parallel to the axis (a seam or a split line)."""
    if edge.geom_type != GeomType.LINE:
        return False
    d = _sub(_v(edge.position_at(1.0)), _v(edge.position_at(0.0)))
    return _norm(_cross(d, bore.direction)) <= _PARALLEL_SIN * max(_norm(d), 1.0)


def _end_edges(body: _Body, bore: _Bore, end: float) -> list[tuple[Edge, int]] | None:
    """The wall's edges at *end*, each with the face across it, or ``None`` when
    the end is not a circle square to the axis (a slanted or a crossed end)."""
    out: list[tuple[Edge, int]] = []
    for i in bore.walls:
        for edge in body.faces[i].edges():
            ts = _edge_ts(edge, bore.origin, bore.direction)
            if all(abs(t - end) > _TOUCH_MM for t in ts) or _along_axis(edge, bore):
                continue  # away from the end, or a line running up the wall
            if edge.geom_type != GeomType.CIRCLE or any(
                abs(t - end) > _TOUCH_MM for t in ts
            ):
                return None
            across = [j for j in body.faces_across(edge) if j not in bore.walls]
            out.extend((edge, j) for j in across)
    return out or None


def _square_plane(body: _Body, bore: _Bore, i: int) -> bool:
    normal = body.normal(i)
    return normal is not None and _norm(_cross(normal, bore.direction)) <= _PARALLEL_SIN


def _coaxial(body: _Body, bore: _Bore, i: int) -> bool:
    axis = body.axis(i)
    return axis is not None and _same_line(
        bore.origin, bore.direction, axis[0], axis[1]
    )


def _bottom(
    body: _Body, bore: _Bore, sense: float, *, tipped: bool = False
) -> tuple[float, bool] | None:
    """Where the depth is measured to at the bore's end on side *sense*, and
    whether the bottom is a step a smaller hole may leave by; ``None`` when the
    end is not one of the recognised bottoms all the way round. *tipped*: a Hole
    feature says there is a drill point, so its cone need not reach its apex."""
    end = bore.t_max if sense > 0 else bore.t_min
    edges = _end_edges(body, bore, end)
    if edges is None or not _goes_round_at_end(body, bore, sense):
        return None

    def meets_axis(i: int, t: float) -> bool:
        point = Vector(*_at(bore.origin, bore.direction, t))
        return body.faces[i].distance_to(point) <= _TOUCH_MM

    def bottom_of(edge: Edge, i: int) -> tuple[float, bool] | None:
        face = body.faces[i]
        if _square_plane(body, bore, i):
            outward = _v(face.normal_at(edge.position_at(0.5)))
            back_up = _dot(outward, bore.direction) * sense < 0.0
            return (end, True) if back_up else None
        if not _coaxial(body, bore, i):
            return None
        if face.geom_type == GeomType.CONE:
            apex = BRepAdaptor_Surface(face.wrapped).Cone().Apex()
            t = _dot(_sub((apex.X(), apex.Y(), apex.Z()), bore.origin), bore.direction)
            pointed = (t - end) * sense > 0 and (tipped or meets_axis(i, t))
            return (end, False) if pointed else None  # depth to the shoulder
        if face.geom_type == GeomType.TORUS:
            for j in sorted(body.neighbours([i]) - set(bore.walls)):
                if not _square_plane(body, bore, j):
                    continue
                floor = _v(body.faces[j].center())
                t = _dot(_sub(floor, bore.origin), bore.direction)
                if (t - end) * sense > 0 and meets_axis(j, t):
                    return t, False
        return None

    found = {bottom_of(edge, i) for edge, i in edges}
    return found.pop() if len(found) == 1 else None


def _goes_round_at_end(body: _Body, bore: _Bore, sense: float) -> bool:
    """Is the wall whole right up to its end on side *sense*?"""
    inset = min(_WALL_CLEARANCE_MM, (bore.t_max - bore.t_min) / 100.0)
    t = bore.t_max - inset if sense > 0 else bore.t_min + inset
    return _goes_round(body, [bore], t)


#: A coaxial face past a bore's end: its kind, its smallest and largest radius,
#: and how far from the end it starts and stops (mm, rounded for comparison).
_Step = tuple[str, float, float, float, float]


def _steps(body: _Body, bore: _Bore, sense: float) -> tuple[_Step, ...]:
    """The recess at an end: every coaxial hole wall or cone past it, reached from
    the bore over coaxial faces and steps square to the axis (so a separate blind
    hole on the same line, drilled from the far side, is not one)."""
    end = bore.t_max if sense > 0 else bore.t_min
    reached: set[int] = set(bore.walls)
    front = list(bore.walls)
    while front:
        front = [
            i
            for i in body.neighbours(front) - reached
            if _coaxial(body, bore, i) or _square_plane(body, bore, i)
        ]
        reached.update(front)
    out: list[_Step] = []
    for i in sorted(reached - set(bore.walls)):
        face = body.faces[i]
        if not _coaxial(body, bore, i):
            continue
        if not _is_concave(face, bore.origin, bore.direction):
            continue
        ts: list[float] = []
        radii: list[float] = []
        for edge in face.edges():
            for u in (0.0, 0.25, 0.5, 0.75, 1.0):
                p = _sub(_v(edge.position_at(u)), bore.origin)
                ts.append((_dot(p, bore.direction) - end) * sense)
                radii.append(_norm(_cross(p, bore.direction)))
        if ts and max(ts) > _TOUCH_MM:
            numbers = (min(radii), max(radii), min(ts), max(ts))
            a, b, c, d = (round(x, 3) + 0.0 for x in numbers)
            out.append((str(face.geom_type.name), a, b, c, d))
    return tuple(sorted(out))


def _hole_feature(
    body: _Body,
    bore: _Bore,
    face_names: Sequence[str | None] | None,
    holes: HoleFeatures | None,
) -> HoleParamsV1 | None:
    """The Hole feature whose bore wall these faces are, when they all agree."""
    if not face_names or not holes or len(face_names) != len(body.faces):
        return None
    ids: set[str] = set()
    for i in bore.walls:
        name = face_names[i]
        match = _HOLE_WALL.search(name) if name is not None else None
        if match is None:
            return None
        ids.add(match.group(1))
    if len(ids) != 1:
        return None
    params = holes.get(uuid.UUID(ids.pop()))
    if params is None or abs(params.diameter_mm / 2.0 - bore.radius) > _SAME_MM:
        return None
    return params


def _recess_depth(params: HoleParamsV1) -> float:
    """How far below the placement face the bore's own wall starts."""
    recess = params.type
    if isinstance(recess, HoleCounterbore):
        return recess.cbore_depth_mm
    if isinstance(recess, HoleCountersink):
        half = math.radians(recess.csink_angle_deg) / 2.0
        return (recess.csink_diameter_mm - params.diameter_mm) / 2.0 / math.tan(half)
    return 0.0


def _recess_intact(
    body: _Body,
    bore: _Bore,
    params: HoleParamsV1,
    face_names: Sequence[str | None] | None,
) -> bool:
    """Is the feature's counterbore / countersink still on the body at its full
    size? A later cut across the placement face leaves the bore's own wall alone,
    so only the recess shows that the feature's depths (from the face) are stale.
    Its faces must run square from end to end over exactly the feature's depth."""
    recess = _recess(params)
    if recess is None:
        return True
    assert face_names is not None  # `params` was found through them
    if isinstance(recess, HoleCounterbore):
        role, mouth = "cbore_wall", recess.cbore_diameter_mm / 2.0
    else:
        role, mouth = "csink_cone", recess.csink_diameter_mm / 2.0
    wall = face_names[bore.walls[0]]
    assert wall is not None
    name = wall[: -len("wall")] + role
    rims: list[tuple[float, float]] = []  # (axial position, radius)
    for i, face in enumerate(body.faces):
        if face_names[i] != name:
            continue
        for edge in face.edges():
            if edge.geom_type == GeomType.LINE:
                continue  # the seam
            if edge.geom_type != GeomType.CIRCLE:
                return False
            ts = _edge_ts(edge, bore.origin, bore.direction)
            if max(ts) - min(ts) > _TOUCH_MM:
                return False
            rims.append((ts[0], float(edge.radius)))
    if not rims:
        return False
    lo, hi = min(t for t, _ in rims), max(t for t, _ in rims)
    return (
        abs(hi - lo - _recess_depth(params)) <= _TOUCH_MM
        and all(min(t - lo, hi - t) <= _TOUCH_MM for t, _ in rims)
        and abs(max(r for _, r in rims) - mouth) <= _TOUCH_MM
    )


def _recess(params: HoleParamsV1 | None) -> HoleCounterbore | HoleCountersink | None:
    if params is None or isinstance(params.type, HoleSimple):
        return None
    return params.type


def _read(
    body: _Body,
    bore: _Bore,
    void: _Void,
    face_names: Sequence[str | None] | None,
    holes: HoleFeatures | None,
) -> _Reading:
    """The proven callout facts of *bore*, or :class:`HoleNotReadableError`."""
    params = _hole_feature(body, bore, face_names, holes)
    if params is not None and not _recess_intact(body, bore, params, face_names):
        raise HoleNotReadableError(
            "This hole's counterbore or countersink no longer matches its Hole "
            "feature (a later feature changed it). Dimension it by hand."
        )
    if not void.empty(bore.t_min, bore.t_max):
        raise HoleNotReadableError(
            "Something stands in this hole, so it is not a plain bore. Dimension it "
            "by hand."
        )
    recess = _recess(params)
    out_low = void.empty(-math.inf, bore.t_min)
    out_high = void.empty(bore.t_max, math.inf)
    if out_low and out_high:
        if params is not None and params.depth.kind == "blind":
            raise HoleNotReadableError(
                "This hole runs through the part, but its Hole feature is blind: "
                "a later feature changed it. Dimension it by hand."
            )
        steps = _steps(body, bore, -1.0), _steps(body, bore, 1.0)
        return _Reading(True, None, recess, steps, params is not None)
    if out_low == out_high:
        raise HoleNotReadableError(
            "Neither end of this hole leaves the part clear. Dimension it by hand."
        )
    mouth_sense = 1.0 if out_high else -1.0
    tip = None if params is None else getattr(params.depth, "tip_angle_deg", None)
    bottom = _bottom(body, bore, -mouth_sense, tipped=tip is not None)
    if bottom is None:
        raise HoleNotReadableError(
            "This hole is blocked, but not by a bottom that gives it a depth (it "
            "ends in another cut or a shaped bottom, or something stands across its "
            "exit). Dimension it by hand."
        )
    depth_at, stepped = bottom
    mouth = bore.t_max if out_high else bore.t_min
    wall_depth = abs(mouth - depth_at)
    above = _steps(body, bore, mouth_sense)
    below = _steps(body, bore, -mouth_sense) if stepped else ()
    if params is not None:
        # A "To" hole's depth is where its target is today: measured, not stored.
        measured = wall_depth + _recess_depth(params)
        depth = params.depth.depth_mm if params.depth.kind == "blind" else measured
        if params.depth.kind == "through_all" or abs(depth - measured) > _TOUCH_MM:
            raise HoleNotReadableError(
                "This hole no longer matches its Hole feature (a later feature "
                "changed its depth). Dimension it by hand."
            )
        return _Reading(False, depth, recess, (above, below), True)
    edges = _end_edges(body, bore, mouth)
    if (
        above
        or edges is None
        or not all(_square_plane(body, bore, i) for _, i in edges)
        or not _goes_round_at_end(body, bore, mouth_sense)
    ):
        raise HoleNotReadableError(
            "This blind hole starts in a recess, chamfer or slanted face, so its "
            "depth has no single reading. Dimension it by hand."
        )
    return _Reading(False, wall_depth, None, (above, below), False)


def _same(a: _Reading, b: _Reading) -> bool:
    """Do two holes of one size read the same whole callout? Refused when they
    differ only in a recess that no Hole feature describes: the callout cannot
    say it, so counting either way would print a wrong number."""
    if a.thru != b.thru:
        return False
    if (
        a.depth is not None
        and b.depth is not None
        and abs(a.depth - b.depth) > _TOUCH_MM
    ):
        return False
    if a.recess is not None and b.recess is not None:
        return a.recess == b.recess
    if a.recess == b.recess and a.steps in (b.steps, b.steps[::-1]):
        return True
    if (a.described or not any(a.steps)) and (b.described or not any(b.steps)):
        return a.recess == b.recess
    raise HoleNotReadableError(
        "Another hole of this size has a step or recess that does not come from a "
        "Hole feature, so the count is not certain. Dimension it by hand."
    )


def measure_hole(
    body: BodyShape,
    rim: Edge,
    face_names: Sequence[str | None] | None = None,
    holes: HoleFeatures | None = None,
) -> HoleCallout:
    """The callout facts of the hole whose rim is ``rim`` (see the module docstring).

    *face_names* (aligned with ``body.faces()``) and *holes* (the part's Hole
    features by id) let a Hole feature's own Ø, depth and type be read.

    Raises:
        NotAHoleError: the rim bounds no concave cylindrical face.
        HoleNotReadableError: the callout cannot be proven off the body.
    """
    if rim.geom_type != GeomType.CIRCLE:
        raise NotAHoleError("A hole callout needs the circular rim of a hole.")
    solid = _Body(body)
    if face_names is not None:
        face_names = [_unsplit(name) for name in face_names]
    named = _recess_rim(solid, rim, face_names, holes)
    if named is not None and face_names is not None:
        # A counterbore / countersink rim of a Hole feature: the callout is
        # the hole's, read off its bore (the Hole Wizard callout).
        wall, radius = named
        found, arcs = _holes(solid, radius)
        mine = [h for h in found if all(face_names[j] == wall for j in h[0].walls)]
        if len(mine) != 1:
            raise HoleNotReadableError(
                "This counterbore or countersink's hole could not be found in the "
                "part. Dimension it by hand."
            )
        return _callout(solid, found, arcs, mine[0], face_names, holes)
    c = _v(rim.arc_center)
    found, arcs = _holes(solid, float(rim.radius))

    def bounds(bore: _Bore) -> bool:
        off = _sub(c, bore.origin)
        if _norm(_cross(off, bore.direction)) > _SAME_MM:
            return False
        t = _dot(off, bore.direction)
        return bore.t_min - _TOUCH_MM <= t <= bore.t_max + _TOUCH_MM

    mine = [h for h in found if bounds(h[0])]
    if len(mine) == 1:
        return _callout(solid, found, arcs, mine[0], face_names, holes)
    if mine:
        raise HoleNotReadableError(
            "This rim is shared by two holes on one axis. Dimension it by hand."
        )
    if any(bounds(arc) for arc in arcs):
        raise HoleNotReadableError(
            "This arc is not a whole hole (a slot, a rounded corner or a flatted "
            "bore). Use a radius dimension."
        )
    raise NotAHoleError(
        "This circle is not the rim of a hole. For a boss, use a diameter dimension."
    )


def _recess_rim(
    body: _Body,
    rim: Edge,
    face_names: Sequence[str | None] | None,
    holes: HoleFeatures | None,
) -> tuple[str, float] | None:
    """The wall name and radius of the Hole feature's bore whose counterbore or
    countersink *rim* bounds (``None``: not a recess rim of a Hole feature)."""
    if not face_names or not holes or len(face_names) != len(body.faces):
        return None
    for i in body.faces_across(rim):
        name = face_names[i]
        match = _HOLE_RECESS.search(name) if name is not None else None
        if name is None or match is None:
            continue
        params = holes.get(uuid.UUID(match.group(1)))
        recess = _recess(params)
        if params is None or recess is None:
            continue
        size = (
            recess.cbore_diameter_mm
            if isinstance(recess, HoleCounterbore)
            else recess.csink_diameter_mm
        )
        if abs(params.diameter_mm / 2.0 - float(rim.radius)) <= _SAME_MM:
            continue  # the countersink's bore-sized rim: the bore's own rim
        if abs(size / 2.0 - float(rim.radius)) > _SAME_MM:
            raise HoleNotReadableError(
                "This counterbore or countersink no longer matches its Hole feature "
                "(a later feature changed it). Dimension it by hand."
            )
        return name[: match.start(2)] + "wall", params.diameter_mm / 2.0
    return None


def _callout(
    body: _Body,
    found: Sequence[tuple[_Bore, _Void]],
    arcs: Sequence[_Bore],
    mine: tuple[_Bore, _Void],
    face_names: Sequence[str | None] | None,
    holes: HoleFeatures | None,
) -> HoleCallout:
    """*mine*'s callout, counting the holes proven to read the same."""
    reading = _read(body, *mine, face_names, holes)
    beside = [
        arc
        for arc in arcs
        if _norm(_cross(arc.direction, mine[0].direction)) <= _TWIN_SIN
    ]
    if any(
        _was_a_hole(body, arc, beside, face_names) for arc in beside
    ) or _recess_without_bore(body, mine[0].radius, face_names, holes):
        raise HoleNotReadableError(
            "Another hole of this size breaks an edge or runs into another cut, so "
            "the count is not certain. Dimension it by hand."
        )
    count = 1
    for bore, void in found:
        if bore is mine[0] or _is_named_recess(body, bore, face_names):
            continue
        if _norm(_cross(bore.direction, mine[0].direction)) > _TWIN_SIN:
            continue
        try:
            other = _read(body, bore, void, face_names, holes)
        except HoleNotReadableError as exc:
            raise HoleNotReadableError(
                "Another hole of this size in the part cannot be read, so the count "
                "is not certain. Dimension it by hand."
            ) from exc
        if _same(reading, other):
            count += 1
    cbore = reading.recess if isinstance(reading.recess, HoleCounterbore) else None
    csink = reading.recess if isinstance(reading.recess, HoleCountersink) else None
    return HoleCallout(
        count=count,
        diameter_mm=2.0 * mine[0].radius,
        thru=reading.thru,
        depth_mm=reading.depth,
        cbore_diameter_mm=None if cbore is None else cbore.cbore_diameter_mm,
        cbore_depth_mm=None if cbore is None else cbore.cbore_depth_mm,
        csink_diameter_mm=None if csink is None else csink.csink_diameter_mm,
        csink_angle_deg=None if csink is None else csink.csink_angle_deg,
    )


def _recess_without_bore(
    body: _Body,
    radius: float,
    face_names: Sequence[str | None] | None,
    holes: HoleFeatures | None,
) -> bool:
    """Is there a counterbore or countersink of a Hole of this size whose bore a
    later cut removed? The hole was drilled, but no wall of it is left to count."""
    if not face_names or not holes or len(face_names) != len(body.faces):
        return False
    for name in face_names:
        match = _HOLE_RECESS.search(name) if name is not None else None
        if name is None or match is None:
            continue
        params = holes.get(uuid.UUID(match.group(1)))
        if (
            params is not None
            and abs(params.diameter_mm / 2.0 - radius) <= _TOUCH_MM
            and name[: match.start(2)] + "wall" not in face_names
        ):
            return True
    return False


def _is_named_recess(
    body: _Body, bore: _Bore, face_names: Sequence[str | None] | None
) -> bool:
    """A Hole feature's counterbore: part of that hole's callout, not a hole."""
    if not face_names or len(face_names) != len(body.faces):
        return False
    names = [face_names[i] for i in bore.walls]
    return all(n is not None and _HOLE_RECESS.search(n) for n in names)
