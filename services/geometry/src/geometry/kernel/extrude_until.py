"""Extrude end conditions that are not a typed distance (EXTRUDE-EXTENTS).

``ExtrudeParamsV1.extent`` (:mod:`loft_wire.extrude_extent`): Through All,
Through All - Both, To Next and To Face, as Fusion 360 and SolidWorks define
them (docs/RESEARCH.md §31). Each turns ONE profile region into either

* an :class:`UntilPrism`, a plain prism the caller builds with
  :func:`~geometry.kernel.extrude.extrude_face` (so it has the topology and the
  face names of a blind extrude): every Through All, and a To Face / To Next
  whose end plane is square to the extrusion; or
* an :class:`UntilSolid`, a prism run past the end and trimmed by it: a To
  Face or To Next whose end is tilted or curved.

The depths are measured, never stored: Through All reaches past the bodies'
box at every rebuild, so a cut stays through when the part grows, and To Next
casts rays from the profile into the bodies. Both are pure functions of the
shapes in the given order (determinism, RESEARCH §9). How far past an end a
prism runs (:func:`_margin`) changes no result: the part beyond is outside
every body (Through All) or trimmed away (To Face, To Next).
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false

import math
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from build123d import Face, GeomType, Keep, Plane, Solid, Vector
from OCP.Bnd import Bnd_Box
from OCP.BRepAlgoAPI import BRepAlgoAPI_Section, BRepAlgoAPI_Splitter
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepClass import BRepClass_FaceClassifier
from OCP.BRepClass3d import BRepClass3d_SolidClassifier
from OCP.BRepGProp import BRepGProp_Face
from OCP.BRepIntCurveSurface import BRepIntCurveSurface_Inter
from OCP.gp import gp_Dir, gp_Lin, gp_Pnt, gp_Vec
from OCP.TopAbs import TopAbs_IN, TopAbs_VERTEX
from OCP.TopExp import TopExp_Explorer
from OCP.TopoDS import TopoDS
from OCP.TopTools import TopTools_ListOfShape

from geometry.kernel.extrude import extrude_face
from geometry.kernel.naming import OpHistory
from geometry.kernel.types import BodyShape

ExtentKind = Literal["through_all", "through_all_both", "to_next", "to_face"]

#: Two unit vectors are parallel when ``|a x b|`` is below this, and a ray
#: grazes a face when ``|n . d|`` is (no crossing to classify).
_PARALLEL = 1e-9

#: A ray hit closer than this (mm) to its start is the profile's own plane
#: (a sketch on a face of the body), never the next face.
_START_MM = 1e-6

#: Two end points are on one plane when within this (mm) of it.
_COPLANAR_MM = 1e-6

#: Interior samples per side of the profile's UV grid, and per boundary edge.
_GRID = 5
_EDGE_SAMPLES = 8

#: How far (mm) a boundary sample is moved into the profile, so its ray runs
#: inside the extrusion rather than along its side wall.
_INSET_MM = 1e-3


class ExtentNoNextError(ValueError):
    """To Next found no next face for the whole profile (``extent_no_next``)."""


class ExtentFaceUnreachableError(ValueError):
    """The To Face plane cannot end the profile's extrusion
    (``extent_face_unreachable``)."""


@dataclass(frozen=True)
class UntilPrism:
    """A plain prism: *face* (on *plane*) swept *distance* along the plane
    normal, or against it with *reverse*."""

    face: Face
    plane: Plane
    distance: float
    reverse: bool


@dataclass(frozen=True)
class UntilSolid:
    """The extrusion solid itself (trimmed by a tilted or curved end), and the
    history of the longer prism it was cut from."""

    solid: Solid
    history: OpHistory


def _box(shapes: Sequence[BodyShape | Face]) -> Bnd_Box:
    box = Bnd_Box()
    for shape in shapes:
        BRepBndLib.Add_s(shape.wrapped, box, False)
    return box


def _corners(box: Bnd_Box) -> list[Vector]:
    x0, y0, z0, x1, y1, z1 = box.Get()
    return [Vector(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]


def _margin(box: Bnd_Box) -> float:
    """How far past an end a prism runs: 1 mm plus 1 % of the box diagonal."""
    x0, y0, z0, x1, y1, z1 = box.Get()
    return 1.0 + 0.01 * math.dist((x0, y0, z0), (x1, y1, z1))


def _reach(corners: Sequence[Vector], origin: Vector, sense: Vector) -> float:
    """The farthest any of *corners* lies from *origin* along *sense*."""
    return max((corner - origin).dot(sense) for corner in corners)


def _sense(plane: Plane, reverse: bool) -> Vector:
    return plane.z_dir * (-1.0 if reverse else 1.0)


def through_all(
    face: Face,
    plane: Plane,
    reverse: bool,
    bodies: Sequence[BodyShape],
    *,
    both: bool,
) -> UntilPrism:
    """Through All (along the row's sense) or Through All - Both (*both*).

    The prism runs from the sketch plane (or, with *both*, from behind every
    body) to past every body, measured on the box of the bodies and the
    profile. With no material ahead it is a margin deep, so the cut reports
    that it removed nothing (``cut_removed_nothing``), never a silent ok.
    """
    box = _box([*bodies, face])
    corners = _corners(box)
    margin = _margin(box)
    sense = _sense(plane, reverse)
    ahead = max(_reach(corners, plane.origin, sense), 0.0) + margin
    if not both:
        return UntilPrism(face, plane, ahead, reverse)
    behind = max(_reach(corners, plane.origin, -sense), 0.0) + margin
    shift = plane.z_dir * (behind if reverse else -behind)
    slid = face.translate(shift, transform=True)
    return UntilPrism(
        slid, plane.offset(behind if reverse else -behind), ahead + behind, reverse
    )


# --- To Face ----------------------------------------------------------------------


def _crosses(face: Face, target: Plane) -> bool:
    """Whether the infinite *target* plane meets *face* (crosses or touches):
    the exact OCCT section of the two holds a vertex."""
    section = BRepAlgoAPI_Section(face.wrapped, target.wrapped, False)
    section.Build()
    if not section.IsDone():
        return True
    return TopExp_Explorer(section.Shape(), TopAbs_VERTEX).More()


def _toward(face: Face, plane: Plane, target: Plane) -> tuple[bool, float]:
    """Which way the profile must go to reach *target*, and how far its
    farthest point is from it: ``(reverse, depth)``.

    Raises:
        ExtentFaceUnreachableError: the target is parallel to the extrusion,
            or it crosses or touches the profile (part of the profile would
            have to go each way).
    """
    normal = plane.z_dir
    cosine = normal.dot(target.z_dir)
    if abs(cosine) < _PARALLEL:
        raise ExtentFaceUnreachableError(
            "The To Face plane is parallel to the extrusion direction, so the "
            "profile can never reach it. Pick a face or plane across the "
            "extrusion."
        )
    if _crosses(face, target):
        raise ExtentFaceUnreachableError(
            "The To Face plane cuts through the profile itself, so part of the "
            "profile would have to extrude each way. Pick a face or plane that "
            "lies wholly on one side of the sketch."
        )
    # Distance along the plane normal from any profile point to the target:
    # t = (q - p) . m / (n . m). The profile does not cross, so one sign.
    probe = face.center()
    reverse = (target.origin - probe).dot(target.z_dir) / cosine < 0
    sense = _sense(plane, reverse)
    along = sense.dot(target.z_dir)
    if _square(plane, target):
        # Every profile point is equally far: measure from the plane origin.
        return reverse, (target.origin - plane.origin).dot(target.z_dir) / along
    corners = _corners(_box([face]))
    return reverse, max((target.origin - c).dot(target.z_dir) / along for c in corners)


def _square(plane: Plane, target: Plane) -> bool:
    return plane.z_dir.cross(target.z_dir).length < _PARALLEL


def _trimmed(
    face: Face, plane: Plane, reverse: bool, depth: float, target: Plane
) -> UntilSolid:
    """The prism run *depth* plus a margin, cut back at the *target* plane."""
    box = _box([face])
    history = OpHistory()
    long = extrude_face(face, plane, depth + _margin(box), reverse, history=history)
    sense = _sense(plane, reverse)
    keep_normal = target.z_dir if target.z_dir.dot(sense) > 0 else -target.z_dir
    cutter = Plane(origin=target.origin, x_dir=target.x_dir, z_dir=keep_normal)
    kept = long.split(cutter, keep=Keep.BOTTOM)
    solids = kept.solids() if kept is not None else []
    if len(solids) != 1:
        raise ExtentFaceUnreachableError(
            "The extrusion could not be ended on that face or plane; pick "
            "another, or use a distance."
        )
    return UntilSolid(solids[0], history)


def to_plane(face: Face, plane: Plane, target: Plane) -> UntilPrism | UntilSolid:
    """To Face: the extrusion from the profile to the *target* plane.

    It goes toward whichever side the plane lies on (Fusion's To Object), so
    ``direction`` is not consulted. A plane square to the extrusion makes a
    plain prism of the exact depth; a tilted one trims a longer prism.
    """
    reverse, depth = _toward(face, plane, target)
    if _square(plane, target):
        return UntilPrism(face, plane, depth, reverse)
    return _trimmed(face, plane, reverse, depth, target)


# --- To Next ----------------------------------------------------------------------


def _samples(face: Face, plane: Plane) -> list[Vector]:
    """Points of the profile to cast rays from, in a fixed order: a UV grid of
    its interior, then points along each boundary edge moved just inside."""
    points: list[Vector] = []
    for i in range(_GRID):
        for j in range(_GRID):
            point = face.position_at((i + 0.5) / _GRID, (j + 0.5) / _GRID)
            if _inside(face, point):
                points.append(point)
    for edge in face.edges():
        for k in range(_EDGE_SAMPLES):
            point = edge.position_at((k + 0.5) / _EDGE_SAMPLES)
            across = plane.z_dir.cross(edge.tangent_at((k + 0.5) / _EDGE_SAMPLES))
            for moved in (point + across * _INSET_MM, point - across * _INSET_MM):
                if _inside(face, moved):
                    points.append(moved)
                    break
    return points


def _inside(face: Face, point: Vector) -> bool:
    classifier = BRepClass_FaceClassifier(
        face.wrapped, gp_Pnt(point.X, point.Y, point.Z), 1e-7
    )
    return classifier.State() == TopAbs_IN


@dataclass(frozen=True)
class _Hit:
    distance: float
    face: Face


def _next_hit(
    start: Vector, sense: Vector, bodies: Sequence[BodyShape], leaving: bool
) -> _Hit | None:
    """The nearest crossing ahead of *start* that ENTERS a body (an add) or
    LEAVES one (*leaving*, a cut), over every body."""
    ray = gp_Lin(gp_Pnt(start.X, start.Y, start.Z), gp_Dir(sense.X, sense.Y, sense.Z))
    best: _Hit | None = None
    for body in bodies:
        inter = BRepIntCurveSurface_Inter()
        inter.Init(body.wrapped, ray, 1e-7)
        while inter.More():
            w = inter.W()
            if w > _START_MM and (best is None or w < best.distance):
                hit_face = inter.Face()
                pnt, normal = gp_Pnt(), gp_Vec()
                BRepGProp_Face(hit_face).Normal(inter.U(), inter.V(), pnt, normal)
                if normal.Magnitude() > 0:
                    along = (
                        normal.X() * sense.X
                        + normal.Y() * sense.Y
                        + normal.Z() * sense.Z
                    ) / normal.Magnitude()
                    if (along > _PARALLEL) if leaving else (along < -_PARALLEL):
                        best = _Hit(w, Face(TopoDS.Face_s(hit_face)))
            inter.Next()
    return best


def _face_plane(face: Face) -> Plane | None:
    if face.geom_type != GeomType.PLANE:
        return None
    return Plane(face)


def to_next(
    face: Face,
    plane: Plane,
    reverse: bool,
    bodies: Sequence[BodyShape],
    *,
    leaving: bool,
) -> UntilPrism | UntilSolid:
    """To Next: along the row's sense to the next face the profile meets
    (SolidWorks' Up To Next). An add (*leaving* false) stops where it first
    ENTERS a body; a cut stops where it first LEAVES material, so a cut from
    outside a tube opens the near wall only.

    The end is found by casting a ray from each profile sample
    (:func:`_samples`). The whole profile must meet ONE end: faces that are
    all on one plane (that plane ends it), or one curved face (which trims
    it).

    Raises:
        ExtentNoNextError: part of the profile meets nothing, or it meets
            faces at different depths that no single plane or face holds.
    """
    sense = _sense(plane, reverse)
    hits: list[_Hit] = []
    for point in _samples(face, plane):
        hit = _next_hit(point, sense, bodies, leaving)
        if hit is None:
            what = "leaves any material" if leaving else "meets any body"
            raise ExtentNoNextError(
                f"No next face: part of the profile never {what} in the "
                "extrude direction. Flip the direction, move the sketch, or "
                "use a distance."
            )
        hits.append(hit)
    first = hits[0]
    end = _face_plane(first.face)
    if end is not None and all(_on_plane(hit, end) for hit in hits):
        if _square(plane, end):
            depth = (end.origin - plane.origin).dot(sense)
            return UntilPrism(face, plane, depth, reverse)
        # Sized from the profile's box corners, not the sampled hits: the
        # samples never sit on the profile's corners, and a plane rising
        # toward a corner would leave the prism short of it (a flat cap).
        along = sense.dot(end.z_dir)
        corners = _corners(_box([face]))
        depth = max((end.origin - c).dot(end.z_dir) / along for c in corners)
        depth = max(depth, *(hit.distance for hit in hits))
        return _trimmed(face, plane, reverse, depth, end)
    if all(hit.face.is_same(first.face) for hit in hits):
        return _split_at(face, plane, reverse, hits, first.face)
    raise ExtentNoNextError(
        "No single next face: the profile meets faces at different depths. "
        "Use To Face, a distance, or split the profile."
    )


def _on_plane(hit: _Hit, end: Plane) -> bool:
    other = _face_plane(hit.face)
    if other is None:
        return False
    return (
        end.z_dir.cross(other.z_dir).length < _PARALLEL
        and abs((other.origin - end.origin).dot(end.z_dir)) <= _COPLANAR_MM
    )


def _split_at(
    face: Face, plane: Plane, reverse: bool, hits: Sequence[_Hit], end: Face
) -> UntilSolid:
    """The prism cut back at the curved face *end*: the piece holding the
    profile's start.

    The long prism reaches past the box of the profile and the end face
    together, not the sampled hits, so no corner of the profile falls short
    of the end."""
    box = _box([face, end])
    sense = _sense(plane, reverse)
    depth = max(
        _reach(_corners(box), plane.origin, sense),
        *(hit.distance for hit in hits),
    )
    margin = _margin(box)
    history = OpHistory()
    long = extrude_face(face, plane, depth + margin, reverse, history=history)
    arguments, tools = TopTools_ListOfShape(), TopTools_ListOfShape()
    arguments.Append(long.wrapped)
    tools.Append(end.wrapped)
    splitter = BRepAlgoAPI_Splitter()
    splitter.SetArguments(arguments)
    splitter.SetTools(tools)
    splitter.Build()
    if not splitter.IsDone():
        raise ExtentNoNextError(
            "The extrusion could not be ended on the next face; use To Face "
            "or a distance."
        )
    probe = face.center() + sense * (min(hit.distance for hit in hits) / 2.0)
    point = gp_Pnt(probe.X, probe.Y, probe.Z)
    pieces = Solid(splitter.Shape()).solids()
    for piece in pieces:
        if BRepClass3d_SolidClassifier(piece.wrapped, point, 1e-7).State() == TopAbs_IN:
            reach = _reach(_corners(_box([piece])), plane.origin, sense)
            if reach < depth + margin / 2.0:
                return UntilSolid(piece, history)
    raise ExtentNoNextError(
        "The next face does not close off the whole profile; use To Face or a distance."
    )
