"""Hole callouts: measure a hole's diameter, depth / THRU and count off the body.

DRAWINGS-DRAFTER (benchmark 2026-12 item 8: "no hole callouts"). A callout is
what SolidWorks' Hole Callout, Fusion's hole note and Onshape's hole callout
stamp beside a hole: ``4X Ø9 THRU``. The user picks one RIM of the hole; this
module finds the bore that rim bounds and reads the callout off the current
body, so it follows every model edit.

A callout NEVER GUESSES. Every fact is proven, or the hole is refused
(:class:`HoleNotReadableError`, the sheet's "dimension it by hand"):

* **The bore.** The concave cylindrical faces of one radius on one axis line,
  joined where the axis between them runs through empty space (a seam, a fused
  boss, or a cross-drilled bore that splits the wall is still one bore; two
  blind holes drilled toward each other with material between are two). The
  picked rim must lie on the bore's span, so the two blind holes are told apart
  by WHERE the rim is, not only by its axis and radius.
* **THRU** only when an open exit is proven at both ends: the axis line,
  intersected exactly with the solid, meets no material past either end.
* **DEEP** only when one end is open and a CLOSING FACE is found by walking
  the faces from the other end: a flat bottom (a plane square to the axis that
  the axis meets), a drill point (a coaxial cone whose apex the axis meets;
  the depth is to the shoulder, as SolidWorks and Fusion call it out), or a
  corner fillet (a coaxial torus) leading to a flat bottom (the depth is to
  the floor). The open end must be a plain flat mouth (no recess, chamfer or
  slanted face), so the depth has one meaning.
* **The count.** Every bore of the same radius on a parallel axis that is a
  separate, complete bore and READS the same callout (the SolidWorks rule:
  identical holes from any feature are counted).

A hole made by a Hole feature reads the FEATURE's own Ø, depth and type (the
SolidWorks Hole Wizard callout reads the feature, not the geometry: a
counterbored blind hole's depth is from the placement face), but only while
the geometry agrees: a through-all hole must still be proven open at both ends,
a blind one must still be closed at its floor with the bore length the feature
implies. A later feature that changed the hole is refused, never printed from
stale parameters. Holes made by cuts or revolves fall back to the geometry.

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
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

from build123d import Edge, Face, GeomType, Vector
from loft_wire.drawings import HoleCallout
from loft_wire.features import EvaluatedFeatureInput, HoleFeature
from loft_wire.hole_params import (
    HoleCounterbore,
    HoleCountersink,
    HoleParamsV1,
    HoleSimple,
)
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.BRepAlgoAPI import BRepAlgoAPI_Common
from OCP.BRepTools import BRepTools
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE
from OCP.TopExp import TopExp, TopExp_Explorer
from OCP.TopoDS import TopoDS
from OCP.TopTools import (
    TopTools_IndexedDataMapOfShapeListOfShape,
    TopTools_IndexedMapOfShape,
)

from geometry.kernel.types import BodyShape

#: Two bores are the same size / on the same line within this (mm) — the kernel
#: linear tolerance twin used by the drawing anchors.
_SAME_MM = 1e-6
#: Two axes are parallel when the sine of the angle between them is under this.
_PARALLEL_SIN = 1e-7
#: Positions along an axis agree within this (mm): the linear tolerance of the
#: booleans that made the faces.
_TOUCH_MM = 1e-4

_V = tuple[float, float, float]

#: A Hole feature's bore wall: ``<feature id>:hole:<instance>:wall``, at the end
#: of a pattern / mirror copy's ``<copy id>:<label>:<source name>`` chain.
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
class _End:
    """What closes one end of a bore: ``open``, or the axial position of the depth."""

    open: bool
    depth_at: float = 0.0


@dataclass(frozen=True)
class _Reading:
    thru: bool
    depth: float | None
    recess: HoleCounterbore | HoleCountersink | None = None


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


@dataclass
class _Body:
    """The body with its face list, face adjacency and the exact material
    along every axis line asked about (cached: the count reads many bores)."""

    shape: BodyShape
    faces: list[Face] = field(default_factory=list)
    _index: TopTools_IndexedMapOfShape = field(
        default_factory=TopTools_IndexedMapOfShape
    )
    _edge_faces: TopTools_IndexedDataMapOfShapeListOfShape = field(
        default_factory=TopTools_IndexedDataMapOfShapeListOfShape
    )
    _material: dict[tuple[float, ...], list[tuple[float, float]]] = field(
        default_factory=dict
    )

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
        for shape in self._edge_faces.FindFromKey(edge.wrapped):
            index = self._order.get(self._index.FindIndex(shape))
            if index is not None and index not in out:
                out.append(index)
        return out

    def neighbours(self, faces: Sequence[int]) -> set[int]:
        """Faces sharing an edge with any of *faces* (excluding them)."""
        out: set[int] = set()
        for i in faces:
            for edge in self.faces[i].edges():
                out.update(self.faces_across(edge))
        return out - set(faces)

    def material(self, origin: _V, direction: _V) -> list[tuple[float, float]]:
        """The spans (axial positions from *origin*) where the infinite line
        through *origin* along *direction* lies inside the solid: the exact
        boolean common of a line segment longer than the body with the body."""
        key = tuple(round(x, 9) for x in (*origin, *direction))
        cached = self._material.get(key)
        if cached is not None:
            return cached
        box = self.shape.bounding_box()
        reach = _norm(_sub(_v(box.max), _v(box.min))) + _norm(
            _sub(_v(box.center()), origin)
        )
        a = Vector(*_at(origin, direction, -reach - 1.0))
        b = Vector(*_at(origin, direction, reach + 1.0))
        op = BRepAlgoAPI_Common(Edge.make_line(a, b).wrapped, self.shape.wrapped)
        op.Build()
        spans: list[tuple[float, float]] = []
        if op.IsDone():
            explorer = TopExp_Explorer(op.Shape(), TopAbs_EDGE)
            while explorer.More():
                piece = Edge(TopoDS.Edge_s(explorer.Current()))
                ts = [
                    _dot(_sub(_v(piece.position_at(u)), origin), direction)
                    for u in (0.0, 1.0)
                ]
                if abs(ts[1] - ts[0]) > _TOUCH_MM:
                    spans.append((min(ts), max(ts)))
                explorer.Next()
        else:  # pragma: no cover - a line/solid common does not fail on a valid body
            spans = [(-math.inf, math.inf)]  # unknown material reads as never open
        spans.sort()
        self._material[key] = spans
        return spans


def _bores(body: _Body) -> list[_Bore]:
    """Every distinct bore of the body: concave cylinders of one radius on one
    axis line, joined where the axis between them crosses no material."""
    walls: list[_Bore] = []
    for index, face in enumerate(body.faces):
        if face.geom_type != GeomType.CYLINDER:
            continue
        axis = _axis_of(face)
        assert axis is not None
        origin, direction, radius = axis
        if not _is_concave(face, origin, direction):
            continue
        # The V parameter of a cylinder runs along its own axis from its own
        # location, so the UV bounds are the face's exact axial extent.
        _, _, v_min, v_max = BRepTools.UVBounds_s(TopoDS.Face_s(face.wrapped))
        walls.append(_Bore(origin, direction, radius, v_min, v_max, (index,)))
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
        material = body.material(spans[0].origin, spans[0].direction)
        run = spans[0]
        for wall in spans[1:]:
            gap_lo, gap_hi = run.t_max, wall.t_min
            solid_between = any(
                a < gap_hi - _TOUCH_MM and b > gap_lo + _TOUCH_MM for a, b in material
            )
            if not solid_between:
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


def _first_material(
    bore: _Bore, spans: list[tuple[float, float]], sense: float
) -> float | None:
    """Where the axis next enters material past the bore's end on side *sense*
    (``None``: it never does)."""
    end = bore.t_max if sense > 0 else bore.t_min
    hits = [
        (a if sense > 0 else b)
        for a, b in spans
        if (a > end - _TOUCH_MM if sense > 0 else b < end + _TOUCH_MM)
    ]
    if not hits:
        return None
    return min(hits) if sense > 0 else max(hits)


def _closure(body: _Body, bore: _Bore, sense: float, t_hit: float) -> _End | None:
    """The recognised bottom the axis meets at *t_hit*, walking from the walls:
    a flat floor, a drill point, or a corner fillet into a flat floor."""
    end = bore.t_max if sense > 0 else bore.t_min
    hit = Vector(*_at(bore.origin, bore.direction, t_hit))
    near = body.neighbours(bore.walls)

    def meets_axis(i: int) -> bool:
        return body.faces[i].distance_to(hit) <= _TOUCH_MM

    def flat_floor(i: int) -> bool:
        normal = _plane_normal(body.faces[i])
        return (
            normal is not None
            and _norm(_cross(normal, bore.direction)) <= _PARALLEL_SIN
            and meets_axis(i)
        )

    def coaxial(i: int, kind: GeomType) -> bool:
        face = body.faces[i]
        axis = _axis_of(face) if face.geom_type == kind else None
        return axis is not None and _same_line(
            bore.origin, bore.direction, axis[0], axis[1]
        )

    for i in sorted(near):
        if abs(t_hit - end) <= _TOUCH_MM and flat_floor(i):
            return _End(open=False, depth_at=end)
        if (t_hit - end) * sense > 0 and coaxial(i, GeomType.CONE) and meets_axis(i):
            return _End(open=False, depth_at=end)  # drill point: to the shoulder
        if (t_hit - end) * sense > 0 and coaxial(i, GeomType.TORUS):
            beyond = body.neighbours([i]) - set(bore.walls)
            if any(flat_floor(j) for j in beyond):  # corner fillet: to the floor
                return _End(open=False, depth_at=t_hit)
    return None


def _end(body: _Body, bore: _Bore, sense: float) -> _End | None:
    """Open, closed (with the depth's end), or ``None`` when neither is proven."""
    spans = body.material(bore.origin, bore.direction)
    lo, hi = bore.t_min + _TOUCH_MM, bore.t_max - _TOUCH_MM
    if any(a < hi and b > lo for a, b in spans):
        return None  # material on the axis inside the bore: not a plain bore
    step = _shoulder(body, bore, sense)
    if step is not None:
        return step  # a flat floor, a counterbore floor, a step down
    t_hit = _first_material(bore, spans, sense)
    if t_hit is None:
        return _End(open=True) if _rim_clear(body, bore, sense) else None
    return _closure(body, bore, sense, t_hit)


#: Lines parallel to the axis just inside the wall that must also leave the part
#: for an end to be open: a counterbore floor or a step-down shoulder leaves the
#: centreline clear but stops the wall.
_RIM_PROBES = 8
_RIM_FRACTION = 0.99


def _rim_clear(body: _Body, bore: _Bore, sense: float) -> bool:
    """Do lines just inside the wall, all round, meet no material past the end?"""
    end = bore.t_max if sense > 0 else bore.t_min
    d = bore.direction
    seed: _V = (1.0, 0.0, 0.0) if abs(d[0]) < 0.9 else (0.0, 1.0, 0.0)
    u = _cross(d, seed)
    u = (u[0] / _norm(u), u[1] / _norm(u), u[2] / _norm(u))
    w = _cross(d, u)
    r = _RIM_FRACTION * bore.radius
    for k in range(_RIM_PROBES):
        angle = 2.0 * math.pi * k / _RIM_PROBES
        ca, sa = math.cos(angle) * r, math.sin(angle) * r
        origin = (
            bore.origin[0] + u[0] * ca + w[0] * sa,
            bore.origin[1] + u[1] * ca + w[1] * sa,
            bore.origin[2] + u[2] * ca + w[2] * sa,
        )
        for a, b in body.material(origin, d):
            if (b > end + _TOUCH_MM) if sense > 0 else (a < end - _TOUCH_MM):
                return False
    return True


def _shoulder(body: _Body, bore: _Bore, sense: float) -> _End | None:
    """A flat step that stops the wall while the centreline runs on (a
    counterbore floor, a step down to a smaller drill): every wall edge at the
    end is a circle square to the axis on a plane square to the axis facing
    back up the bore. The depth is to the step; anything else is unproven."""
    end = bore.t_max if sense > 0 else bore.t_min
    found = False
    for i in bore.walls:
        for edge in body.faces[i].edges():
            ts = _edge_ts(edge, bore.origin, bore.direction)
            if all(abs(t - end) > _TOUCH_MM for t in ts) or _along_axis(edge, bore):
                continue
            if edge.geom_type != GeomType.CIRCLE or any(
                abs(t - end) > _TOUCH_MM for t in ts
            ):
                return None
            for j in body.faces_across(edge):
                if j in bore.walls:
                    continue
                face = body.faces[j]
                normal = _plane_normal(face)
                if (
                    normal is None
                    or _norm(_cross(normal, bore.direction)) > _PARALLEL_SIN
                ):
                    return None
                outward = _v(face.normal_at(edge.position_at(0.5)))
                if _dot(outward, bore.direction) * sense >= 0.0:
                    return None  # faces out of the bore: an exit, not a step
                found = True
    return _End(open=False, depth_at=end) if found else None


def _along_axis(edge: Edge, bore: _Bore) -> bool:
    """A straight wall edge parallel to the axis (a seam or a split line)."""
    if edge.geom_type != GeomType.LINE:
        return False
    d = _sub(_v(edge.position_at(1.0)), _v(edge.position_at(0.0)))
    return _norm(_cross(d, bore.direction)) <= _PARALLEL_SIN * max(_norm(d), 1.0)


def _plain_mouth(body: _Body, bore: _Bore, sense: float) -> bool:
    """Is the open end a flat mouth with nothing coaxial beyond it? Every wall
    edge at the end is a circle square to the axis on a plane square to the axis,
    and no recess (a counterbore, a countersink, a chamfer) sits past it."""
    end = bore.t_max if sense > 0 else bore.t_min
    at_end = 0
    for i in bore.walls:
        for edge in body.faces[i].edges():
            ts = _edge_ts(edge, bore.origin, bore.direction)
            if all(abs(t - end) > _TOUCH_MM for t in ts) or _along_axis(edge, bore):
                continue  # away from the end, or a seam running up the wall
            if edge.geom_type != GeomType.CIRCLE or any(
                abs(t - end) > _TOUCH_MM for t in ts
            ):
                return False
            at_end += 1
            for j in body.faces_across(edge):
                if j in bore.walls:
                    continue
                normal = _plane_normal(body.faces[j])
                if (
                    normal is None
                    or _norm(_cross(normal, bore.direction)) > _PARALLEL_SIN
                ):
                    return False
    if at_end == 0:
        return False
    for i, face in enumerate(body.faces):
        if i in bore.walls or face.geom_type not in (GeomType.CYLINDER, GeomType.CONE):
            continue
        axis = _axis_of(face)
        assert axis is not None
        if not _same_line(bore.origin, bore.direction, axis[0], axis[1]):
            continue
        ts = [t for e in face.edges() for t in _edge_ts(e, bore.origin, bore.direction)]
        if any((t - end) * sense > _TOUCH_MM for t in ts):
            return False
    return True


def _read_geometry(body: _Body, bore: _Bore) -> tuple[_End | None, _End | None]:
    return _end(body, bore, -1.0), _end(body, bore, 1.0)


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


def _read(
    body: _Body,
    bore: _Bore,
    face_names: Sequence[str | None] | None,
    holes: HoleFeatures | None,
) -> _Reading:
    """The proven callout facts of *bore*, or :class:`HoleNotReadableError`."""
    low, high = _read_geometry(body, bore)
    params = _hole_feature(body, bore, face_names, holes)
    if params is not None and not _recess_intact(body, bore, params, face_names):
        raise HoleNotReadableError(
            "This hole's counterbore or countersink no longer matches its Hole "
            "feature (a later feature changed it). Dimension it by hand."
        )
    if low is not None and high is not None and low.open and high.open:
        if params is not None and params.depth.kind != "through_all":
            raise HoleNotReadableError(
                "This hole runs through the part, but its Hole feature is blind: "
                "a later feature changed it. Dimension it by hand."
            )
        return _Reading(thru=True, depth=None, recess=_recess(params))
    ends = [(e, s) for e, s in ((low, -1.0), (high, 1.0)) if e is not None]
    opened = [s for e, s in ends if e.open]
    closed = [e for e, _ in ends if not e.open]
    if len(opened) != 1 or len(closed) != 1:
        raise HoleNotReadableError(
            "This hole's ends could not be proven open or closed (it ends in "
            "another bore, a shaped bottom or a hidden face). Dimension it by hand."
        )
    mouth = bore.t_max if opened[0] > 0 else bore.t_min
    wall_depth = abs(mouth - closed[0].depth_at)
    if params is not None:
        if params.depth.kind != "blind" or (
            abs(params.depth.depth_mm - _recess_depth(params) - wall_depth) > _TOUCH_MM
        ):
            raise HoleNotReadableError(
                "This hole no longer matches its Hole feature (a later feature "
                "changed its depth). Dimension it by hand."
            )
        return _Reading(thru=False, depth=params.depth.depth_mm, recess=_recess(params))
    if not _plain_mouth(body, bore, opened[0]):
        raise HoleNotReadableError(
            "This blind hole starts in a recess, chamfer or slanted face, so its "
            "depth has no single reading. Dimension it by hand."
        )
    return _Reading(thru=False, depth=wall_depth)


def _recess(params: HoleParamsV1 | None) -> HoleCounterbore | HoleCountersink | None:
    if params is None or isinstance(params.type, HoleSimple):
        return None
    return params.type


def _same(a: _Reading, b: _Reading) -> bool:
    if a.recess != b.recess:
        return False
    if a.thru or b.thru:
        return a.thru == b.thru
    assert a.depth is not None and b.depth is not None
    return abs(a.depth - b.depth) <= _TOUCH_MM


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
    c = _v(rim.arc_center)
    radius = float(rim.radius)
    solid = _Body(body)
    bores = _bores(solid)
    recess_bore = _recess_rim_bore(solid, bores, rim, face_names, holes)
    if recess_bore is not None:
        # A counterbore / countersink rim of a Hole feature: the callout is
        # the hole's, read off its bore (the Hole Wizard callout).
        return _callout(solid, bores, recess_bore, face_names, holes)

    def bounds(bore: _Bore) -> bool:
        if abs(bore.radius - radius) > _SAME_MM:
            return False
        if _norm(_cross(_sub(c, bore.origin), bore.direction)) > _SAME_MM:
            return False
        t = _dot(_sub(c, bore.origin), bore.direction)
        return bore.t_min - _TOUCH_MM <= t <= bore.t_max + _TOUCH_MM

    mine = [b for b in bores if bounds(b)]
    if not mine:
        raise NotAHoleError(
            "This circle does not bound a hole (no concave cylindrical wall on its "
            "axis); a hole callout needs a hole's rim. Use a diameter dimension for "
            "a boss."
        )
    if len(mine) > 1:
        raise HoleNotReadableError(
            "This rim is shared by two holes on one axis. Dimension it by hand."
        )
    return _callout(solid, bores, mine[0], face_names, holes)


def _recess_rim_bore(
    body: _Body,
    bores: list[_Bore],
    rim: Edge,
    face_names: Sequence[str | None] | None,
    holes: HoleFeatures | None,
) -> _Bore | None:
    """The bore of the Hole feature whose counterbore or countersink *rim*
    bounds (``None``: not a recess rim of a Hole feature)."""
    if not face_names or not holes or len(face_names) != len(body.faces):
        return None
    for i in body.faces_across(rim):
        name = face_names[i]
        match = _HOLE_RECESS.search(name) if name is not None else None
        if name is None or match is None:
            continue
        params = holes.get(uuid.UUID(match.group(1)))
        recess = None if params is None else params.type
        if isinstance(recess, HoleCounterbore):
            size = recess.cbore_diameter_mm
        elif isinstance(recess, HoleCountersink):
            size = recess.csink_diameter_mm
        else:
            continue
        if abs(size / 2.0 - float(rim.radius)) > _SAME_MM:
            continue  # the countersink's bore-sized rim: the bore's own rim
        wall = name[: match.start(2)] + "wall"
        found = [b for b in bores if all(face_names[j] == wall for j in b.walls)]
        if len(found) != 1:
            raise HoleNotReadableError(
                "This counterbore or countersink's hole could not be found in the "
                "part. Dimension it by hand."
            )
        return found[0]
    return None


def _callout(
    body: _Body,
    bores: list[_Bore],
    mine: _Bore,
    face_names: Sequence[str | None] | None,
    holes: HoleFeatures | None,
) -> HoleCallout:
    """*mine*'s callout, counting the bores that read the same."""
    reading = _read(body, mine, face_names, holes)
    count = 0
    for bore in bores:
        if abs(bore.radius - mine.radius) > _SAME_MM:
            continue
        if _norm(_cross(bore.direction, mine.direction)) > _PARALLEL_SIN:
            continue
        try:
            other = reading if bore is mine else _read(body, bore, face_names, holes)
        except HoleNotReadableError:
            continue
        if _same(other, reading):
            count += 1
    cbore = reading.recess if isinstance(reading.recess, HoleCounterbore) else None
    csink = reading.recess if isinstance(reading.recess, HoleCountersink) else None
    return HoleCallout(
        count=max(count, 1),
        diameter_mm=2.0 * mine.radius,
        thru=reading.thru,
        depth_mm=reading.depth,
        cbore_diameter_mm=None if cbore is None else cbore.cbore_diameter_mm,
        cbore_depth_mm=None if cbore is None else cbore.cbore_depth_mm,
        csink_diameter_mm=None if csink is None else csink.csink_diameter_mm,
        csink_angle_deg=None if csink is None else csink.csink_angle_deg,
    )
