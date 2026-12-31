"""Component patterns: the copies a pattern places, after the solve (ASM-A3).

A pattern (:mod:`loft_wire.component_patterns`) is expanded AFTER the mate
solve, from the solved poses: each copy is its seed's solved pose moved by the
pattern's transform, so a copy is fixed relative to its seed and to the
pattern's reference geometry, the way Fusion 360 places pattern copies. Copies
are not solver bodies and nothing can be jointed to them.

The transforms are world-frame rigid motions, one per copy, shared by every
seed of the pattern:

- **linear**: ``k * spacing`` along the direction (``k = 1 .. count-1``);
- **circular**: a turn of ``k * step`` about the axis, ``step = angle/count``
  for a full 360 degree ring and ``angle/(count-1)`` otherwise;
- **hole** (pattern-driven): for each matching hole ``h`` of each driving
  instance ``j``, ``W_j o T(c_h - c_0) o W_d^-1``, where ``W`` are the driving
  instances' solved poses, ``c_0`` the centre of the hole the copies START
  from, on driver ``d``, and ``c_h`` the hole's, both in the part's own frame.
  That hole is the identity and is skipped. It is the stored ``seed_hole``,
  unless the seeds sit in another hole of the set and in none of the stored
  one (:mod:`geometry.assembly.hole_seats`).

A direction or axis comes from a straight edge (its line, start to end in the
joint-origin convention), a circular edge (its axis through the centre, out of
the face it bounds), or an origin axis. Edges resolve through the same tiered
resolvers as joint origins, so a pattern follows a part edit.

Every failure is a typed per-pattern error and the pattern places nothing; the
rest of the assembly is unaffected (the never-500 posture of §4).

The OCP wheel ships no type stubs; the directives scope that to this file.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

from __future__ import annotations

import math
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field

import numpy as np
from build123d import Face, GeomType, Wire
from loft_wire.assemblies import (
    MAX_ASSEMBLY_INSTANCES,
    occurrence_id,
)
from loft_wire.component_patterns import (
    CircularComponentPattern,
    EdgeAxisRef,
    EvaluatedPattern,
    HoleComponentPattern,
    HoleRef,
    LinearComponentPattern,
    OriginAxisRef,
    PatternCopyRef,
    PatternCount,
    pattern_copy_id,
)
from loft_wire.joints import JointOrigin
from numpy.typing import NDArray
from OCP.BRepAdaptor import BRepAdaptor_Curve
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE
from OCP.TopExp import TopExp
from OCP.TopoDS import TopoDS
from OCP.TopTools import TopTools_IndexedDataMapOfShapeListOfShape

from geometry.assembly.hole_seats import (
    HoleAxis,
    SeatWarning,
    SeedBodies,
    SeedShape,
    hole_depth,
    round_features,
    seed_shape,
    starting_hole,
)
from geometry.assembly.joint_origins import FaceNames, resolve_joint_origin
from geometry.assembly.protocol import AssemblyDefinitionError
from geometry.assembly.transform import Pose, as_vector, quat_normalize
from geometry.kernel.edges import annotated_edge_signatures, resolve_edge_durable
from geometry.kernel.faces import SubshapeAmbiguousError, SubshapeUnresolvedError
from geometry.kernel.occt_lists import items_of
from geometry.kernel.types import BodyShape

Vector = NDArray[np.float64]

#: Two hole centres, radii or plane offsets closer than this (mm) are the same.
#: Far above float64 noise on model coordinates, far below any real hole pitch.
HOLE_MATCH_TOL_MM = 1e-6

#: How far (radians) a rim's arcs may fall short of a full turn.
_SWEEP_TOL_RAD = 1e-6

#: |a.b| above this treats two hole axes as parallel.
_PARALLEL_COS = 1.0 - 1e-9

#: A full ring: the angle at which the last copy would land on the seed.
_FULL_TURN_DEG = 360.0

_ORIGIN_AXES: dict[str, Vector] = {
    "x": np.array([1.0, 0.0, 0.0], dtype=np.float64),
    "y": np.array([0.0, 1.0, 0.0], dtype=np.float64),
    "z": np.array([0.0, 0.0, 1.0], dtype=np.float64),
}


@dataclass(frozen=True)
class PatternTarget:
    """What a pattern may read: one placed part occurrence (service-internal)."""

    body: BodyShape | None
    placement: Pose
    part_key: str
    face_names: Callable[[], FaceNames]


@dataclass(frozen=True)
class SeedPart:
    """One part a seed places: the whole seed for a part instance, or one part
    of a sub-assembly seed (``inner`` is its path below the seed instance)."""

    inner: tuple[uuid.UUID, ...]
    placement: Pose
    part_key: str = ""
    body: BodyShape | None = None


#: Each seed part as the hole search reads it, by part key: once per evaluation.
ShapeCache = dict[str, SeedShape]


@dataclass(frozen=True)
class PatternSeeds:
    """The instances a pattern may repeat (service-internal): the parts each
    places and its name."""

    parts: dict[uuid.UUID, list[SeedPart]]
    names: dict[uuid.UUID, str | None]
    shapes: ShapeCache = field(default_factory=ShapeCache)

    def bodies(self, seed_id: uuid.UUID) -> SeedBodies | None:
        """The seed as the hole search reads it; None when it has no body."""
        found: list[tuple[SeedShape, Pose]] = []
        for part in self.parts[seed_id]:
            if part.body is None:
                continue
            if part.part_key not in self.shapes:
                self.shapes[part.part_key] = seed_shape(part.body)
            found.append((self.shapes[part.part_key], part.placement))
        if not found:
            return None
        return SeedBodies(
            instance_id=seed_id,
            name=self.names.get(seed_id) or "The component",
            parts=tuple(found),
        )


@dataclass(frozen=True)
class PatternCopy:
    """One part a pattern copy places (service-internal)."""

    occurrence_id: uuid.UUID
    path: tuple[uuid.UUID, ...]
    group_id: uuid.UUID
    placement: Pose
    ref: PatternCopyRef
    #: The seed part this copies (its path below the seed instance).
    inner: tuple[uuid.UUID, ...]


class PatternError(Exception):
    """A pattern that cannot be placed, with its typed code."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _unit(vec: Vector, what: str) -> Vector:
    norm = float(np.linalg.norm(vec))
    if norm == 0.0:
        raise PatternError(
            "pattern_axis_degenerate",
            f"The {what} has no direction. Pick another edge or axis.",
        )
    return vec / norm


def _target(
    targets: dict[uuid.UUID, PatternTarget], instance_id: uuid.UUID
) -> PatternTarget:
    found = targets.get(instance_id)
    if found is None:
        raise PatternError(
            "pattern_reference_missing",
            "This pattern was picked on a component that is no longer in the "
            "assembly. Edit the pattern and pick again.",
        )
    if found.body is None:
        raise PatternError(
            "pattern_reference_missing",
            "This pattern was picked on a component that has no body. Fix that "
            "part, or pick another component.",
        )
    return found


def _resolve_origin(
    target: PatternTarget, origin: JointOrigin
) -> tuple[Vector, Vector]:
    """A joint-origin-style point + Z on *target*, in WORLD coordinates."""
    assert target.body is not None
    try:
        frame = resolve_joint_origin(
            target.body, origin, face_names=target.face_names()
        )
    except AssemblyDefinitionError as exc:
        cause = exc.__cause__
        code = (
            "subshape_ambiguous"
            if isinstance(cause, SubshapeAmbiguousError)
            else "subshape_unresolved"
        )
        raise PatternError(code, f"Pattern direction or axis: {exc}") from exc
    point = target.placement.apply_point(as_vector(frame.origin))
    z = target.placement.apply_direction(as_vector(frame.z))
    return point, _unit(z, "picked edge")


def resolve_axis(
    ref: EdgeAxisRef | OriginAxisRef, targets: dict[uuid.UUID, PatternTarget]
) -> tuple[Vector, Vector]:
    """A pattern direction / axis as a world point and unit direction."""
    if isinstance(ref, OriginAxisRef):
        return np.zeros(3, dtype=np.float64), _ORIGIN_AXES[ref.axis].copy()
    target = _target(targets, ref.instance_id)
    if ref.signature.curve == "circle":
        origin = JointOrigin(
            instance_id=ref.instance_id, kind="circle_centre", signature=ref.signature
        )
    else:
        origin = JointOrigin(
            instance_id=ref.instance_id,
            kind="edge_point",
            signature=ref.signature,
            at="start",
        )
    return _resolve_origin(target, origin)


def _rotation(axis: Vector, angle_rad: float) -> Vector:
    half = 0.5 * angle_rad
    s = math.sin(half)
    return quat_normalize(
        np.array([axis[0] * s, axis[1] * s, axis[2] * s, math.cos(half)])
    )


def linear_transforms(
    pattern: LinearComponentPattern, targets: dict[uuid.UUID, PatternTarget]
) -> list[Pose]:
    _point, direction = resolve_axis(pattern.direction, targets)
    if pattern.flip:
        direction = -direction
    identity = np.array([0.0, 0.0, 0.0, 1.0], dtype=np.float64)
    return [
        Pose(t=direction * (pattern.spacing_mm * k), q=identity.copy())
        for k in range(1, pattern.count)
    ]


def circular_step_deg(pattern: CircularComponentPattern) -> float:
    """The angle between neighbouring copies (degrees)."""
    if abs(pattern.angle_deg - _FULL_TURN_DEG) <= 1e-9:
        return _FULL_TURN_DEG / pattern.count
    return pattern.angle_deg / (pattern.count - 1)


def circular_transforms(
    pattern: CircularComponentPattern, targets: dict[uuid.UUID, PatternTarget]
) -> list[Pose]:
    point, axis = resolve_axis(pattern.axis, targets)
    if pattern.flip:
        axis = -axis
    step = math.radians(circular_step_deg(pattern))
    out: list[Pose] = []
    for k in range(1, pattern.count):
        rotation = Pose(t=np.zeros(3, dtype=np.float64), q=_rotation(axis, k * step))
        # About the axis through `point`: p -> R (p - point) + point.
        out.append(Pose(t=point - rotation.apply_direction(point), q=rotation.q))
    return out


def _circle(edge_wrapped: object) -> tuple[Vector, Vector, float]:
    circle = BRepAdaptor_Curve(edge_wrapped).Circle()
    loc = circle.Location()
    d = circle.Axis().Direction()
    centre = np.array([loc.X(), loc.Y(), loc.Z()], dtype=np.float64)
    axis = np.array([d.X(), d.Y(), d.Z()], dtype=np.float64)
    return centre, axis, float(circle.Radius())


@dataclass(frozen=True)
class Hole:
    """A round hole in a planar face of a part (part frame)."""

    centre: Vector
    axis: Vector
    radius: float
    #: The wall is a cone (a countersink), not a cylinder.
    conical: bool
    #: The rim's edges (OCCT shapes), to find the picked one among them.
    edges: tuple[object, ...]


def _edge_faces(body: BodyShape) -> TopTools_IndexedDataMapOfShapeListOfShape:
    ancestors = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(body.wrapped, TopAbs_EDGE, TopAbs_FACE, ancestors)
    return ancestors


def _faces_of(
    edge_wrapped: object, ancestors: TopTools_IndexedDataMapOfShapeListOfShape
) -> list[Face]:
    if not ancestors.Contains(edge_wrapped):
        return []
    return [
        Face(TopoDS.Face_s(shape))
        for shape in items_of(ancestors.FindFromKey(edge_wrapped))
    ]


def _hole_of_wire(
    wire: Wire,
    face: Face,
    normal: Vector,
    ancestors: TopTools_IndexedDataMapOfShapeListOfShape,
) -> Hole | None:
    """The hole an INNER wire of *face* bounds, or None.

    A hole's rim is a full circle (one closed circular edge, or arcs about one
    centre sweeping 2 pi), and its wall is a cylinder going INTO the material,
    against the face's outward normal; a countersink's is a cone. A boss
    standing on the face has the same rim but its wall rises out of the face,
    so it is not a hole; a rounded corner is an arc of the OUTER wire and never
    reaches here.
    """
    edges = wire.edges()
    if not edges or any(edge.geom_type != GeomType.CIRCLE for edge in edges):
        return None
    circles = [_circle(edge.wrapped) for edge in edges]
    centre, axis, radius = circles[0]
    for c, a, r in circles[1:]:
        if (
            abs(r - radius) > HOLE_MATCH_TOL_MM
            or float(np.linalg.norm(c - centre)) > HOLE_MATCH_TOL_MM
            or abs(float(np.dot(a, axis))) < _PARALLEL_COS
        ):
            return None
    sweep = 0.0
    for edge in edges:
        curve = BRepAdaptor_Curve(edge.wrapped)
        sweep += abs(curve.LastParameter() - curve.FirstParameter())
    if abs(sweep - 2.0 * math.pi) > _SWEEP_TOL_RAD:
        return None
    conical = False
    for edge in edges:
        for wall in _faces_of(edge.wrapped, ancestors):
            if wall.wrapped.IsSame(face.wrapped):
                continue
            if wall.geom_type not in (GeomType.CYLINDER, GeomType.CONE):
                return None
            conical = wall.geom_type == GeomType.CONE
            middle = wall.center()
            depth = float(
                np.dot(np.array([middle.X, middle.Y, middle.Z]) - centre, normal)
            )
            if depth >= -HOLE_MATCH_TOL_MM:
                return None  # the wall rises out of the face: a boss
    return Hole(
        centre=centre,
        axis=axis,
        radius=radius,
        conical=conical,
        edges=tuple(edge.wrapped for edge in edges),
    )


def _normal(face: Face) -> Vector:
    n = face.normal_at()
    return np.array([n.X, n.Y, n.Z], dtype=np.float64)


def face_holes(
    face: Face,
    ancestors: TopTools_IndexedDataMapOfShapeListOfShape,
    level: list[Face],
) -> list[Hole]:
    """Every round hole bounded by an inner wire of the planar *face*.

    *level* is every face of the body on the face's plane, facing the same way:
    a circle with material of that level at its centre is not a hole but the
    outer rim of an annular groove around an island.
    """
    normal = _normal(face)
    holes = (
        _hole_of_wire(wire, face, normal, ancestors) for wire in face.inner_wires()
    )
    return [
        hole
        for hole in holes
        if hole is not None
        and not any(other.is_inside(tuple(hole.centre)) for other in level)
    ]


def _level_faces(body: BodyShape, face: Face) -> list[Face]:
    """Every planar face of *body* coplanar with *face*, facing the same way:
    the level a hole pattern's holes are on (a counterbore's floor is one
    annular face per hole)."""
    normal = _normal(face)
    origin = face.center()
    point = np.array([origin.X, origin.Y, origin.Z], dtype=np.float64)
    level: list[Face] = []
    for other in body.faces():
        if other.geom_type != GeomType.PLANE:
            continue
        if float(np.dot(_normal(other), normal)) < _PARALLEL_COS:
            continue
        c = other.center()
        offset = np.array([c.X, c.Y, c.Z], dtype=np.float64) - point
        if abs(float(np.dot(offset, normal))) > HOLE_MATCH_TOL_MM:
            continue
        level.append(other)
    return level


def matching_holes(holes: list[Hole], seed: Hole) -> list[Hole]:
    """The holes like *seed* (same rim) on its face, sorted by centre, so the
    order is a pure function of the geometry."""
    return sorted(
        (
            h
            for h in holes
            if abs(h.radius - seed.radius) <= HOLE_MATCH_TOL_MM
            and h.conical == seed.conical
        ),
        key=lambda h: tuple(round(float(v) / HOLE_MATCH_TOL_MM) for v in h.centre),
    )


def _seed_hole(
    pattern: HoleComponentPattern, driver: PatternTarget
) -> tuple[Hole, list[Hole]]:
    """The seed hole and every hole on its level (part frame): every planar
    face coplanar with the seed's, facing the same way. The rim is resolved
    through the durable edge resolver (so it follows a part edit)."""
    assert driver.body is not None
    try:
        edge = resolve_edge_durable(
            driver.body, pattern.seed_hole.signature, face_names=driver.face_names()
        ).edge
    except SubshapeAmbiguousError as exc:
        raise PatternError("subshape_ambiguous", f"Seed hole: {exc}") from exc
    except SubshapeUnresolvedError as exc:
        raise PatternError("subshape_unresolved", f"Seed hole: {exc}") from exc
    if edge.geom_type == GeomType.CIRCLE:
        ancestors = _edge_faces(driver.body)
        for face in _faces_of(edge.wrapped, ancestors):
            if face.geom_type != GeomType.PLANE:
                continue
            level = _level_faces(driver.body, face)
            for hole in face_holes(face, ancestors, level):
                if any(edge.wrapped.IsSame(rim) for rim in hole.edges):
                    holes = [
                        found
                        for other in level
                        for found in face_holes(other, ancestors, level)
                    ]
                    return hole, holes
    raise PatternError(
        "pattern_hole_not_hole",
        "The picked edge is not the rim of a hole. Pick the full circle where a "
        "round hole meets a flat face.",
    )


def _hole_ref(instance_id: uuid.UUID, target: PatternTarget, hole: Hole) -> HoleRef:
    """*hole* as a stored reference, the way the pick side writes one."""
    assert target.body is not None
    rim = hole.edges[0]
    index = next(
        i for i, edge in enumerate(target.body.edges()) if edge.wrapped.IsSame(rim)
    )
    signatures = annotated_edge_signatures(target.body, target.face_names())
    return HoleRef(instance_id=instance_id, signature=signatures[index])


@dataclass(frozen=True)
class Placed:
    """One world transform per copy (the seed itself excluded), and for a hole
    pattern the hole they start from when it is not the stored one, and a
    warning about it."""

    transforms: list[Pose]
    seed_hole: HoleRef | None = None
    warning: SeatWarning | None = None


def hole_transforms(
    pattern: HoleComponentPattern,
    targets: dict[uuid.UUID, PatternTarget],
    seeds: PatternSeeds,
) -> Placed:
    """One transform per free hole (:mod:`geometry.assembly.hole_seats`)."""
    driver_ids = [pattern.seed_hole.instance_id, *pattern.also_on]
    driver = _target(targets, driver_ids[0])
    picked, on_face = _seed_hole(pattern, driver)
    holes = matching_holes(on_face, picked)
    drivers = [driver]
    for other_id in pattern.also_on:
        other = _target(targets, other_id)
        if other.part_key != driver.part_key:
            raise PatternError(
                "pattern_driver_mismatch",
                "Every component in this hole pattern must be the same part, and "
                "one is not. Take it out of the pattern.",
            )
        drivers.append(other)
    picked_index = next(
        i
        for i, hole in enumerate(holes)
        if float(np.linalg.norm(hole.centre - picked.centre)) <= HOLE_MATCH_TOL_MM
    )
    assert driver.body is not None
    walls = round_features(driver.body)
    depths = [hole_depth(walls, hole.centre, hole.axis) for hole in holes]
    bodies = [seeds.bodies(seed_id) for seed_id in pattern.seed_instance_ids]
    (at_driver, at_hole), warning = starting_hole(
        [seed for seed in bodies if seed is not None],
        [
            HoleAxis(
                driver=j,
                hole=i,
                centre=target.placement.apply_point(hole.centre),
                axis=target.placement.apply_direction(hole.axis),
                radius=hole.radius,
                low=depths[i][0],
                high=depths[i][1],
            )
            for j, target in enumerate(drivers)
            for i, hole in enumerate(holes)
        ],
        (0, picked_index),
    )
    centre = holes[at_hole].centre
    to_driver_frame = drivers[at_driver].placement.inverse()
    identity = np.array([0.0, 0.0, 0.0, 1.0], dtype=np.float64)
    out: list[Pose] = []
    for j, target in enumerate(drivers):
        for i, hole in enumerate(holes):
            if (j, i) == (at_driver, at_hole):
                continue  # the seeds are already there
            move = Pose(t=hole.centre - centre, q=identity.copy())
            out.append(target.placement.compose(move).compose(to_driver_frame))
    corrected = (
        None
        if (at_driver, at_hole) == (0, picked_index)
        else _hole_ref(driver_ids[at_driver], drivers[at_driver], holes[at_hole])
    )
    return Placed(out, corrected, warning)


def pattern_transforms(
    evaluated: EvaluatedPattern,
    targets: dict[uuid.UUID, PatternTarget],
    seeds: PatternSeeds,
) -> Placed:
    pattern = evaluated.pattern
    if isinstance(pattern, LinearComponentPattern):
        return Placed(linear_transforms(pattern, targets))
    if isinstance(pattern, CircularComponentPattern):
        return Placed(circular_transforms(pattern, targets))
    return hole_transforms(pattern, targets, seeds)


def expand_pattern(
    evaluated: EvaluatedPattern,
    seeds: PatternSeeds,
    targets: dict[uuid.UUID, PatternTarget],
    budget: int,
) -> tuple[list[PatternCopy], PatternCount]:
    """The parts *evaluated* adds, and its count, within *budget* parts.

    *seeds* holds each instance of the assembly and the parts it places.
    """
    pattern_id = evaluated.pattern_id
    try:
        for seed_id in evaluated.pattern.seed_instance_ids:
            if seed_id not in seeds.parts:
                raise PatternError(
                    "pattern_seed_missing",
                    "A component picked for this pattern is no longer in the "
                    "assembly. Edit the pattern and pick its components again.",
                )
        placed = pattern_transforms(evaluated, targets, seeds)
        transforms = placed.transforms
        per_copy = sum(len(seeds.parts[s]) for s in evaluated.pattern.seed_instance_ids)
        adds = per_copy * len(transforms)
        if adds > budget:
            raise PatternError(
                "pattern_too_large",
                f"This pattern would add {adds} parts, and an assembly can place at "
                f"most {MAX_ASSEMBLY_INSTANCES}. Reduce the count.",
            )
    except PatternError as exc:
        return [], PatternCount(
            pattern_id=pattern_id,
            count=None,
            error_code=exc.code,
            error_message=exc.message,
        )
    copies: list[PatternCopy] = []
    for seed_id in evaluated.pattern.seed_instance_ids:
        for index, transform in enumerate(transforms, start=1):
            copy_id = pattern_copy_id(pattern_id, seed_id, index)
            ref = PatternCopyRef(
                pattern_id=pattern_id, seed_instance_id=seed_id, index=index
            )
            for part in seeds.parts[seed_id]:
                path = (copy_id, *part.inner)
                copies.append(
                    PatternCopy(
                        occurrence_id=occurrence_id(path) if part.inner else copy_id,
                        path=path if part.inner else (),
                        group_id=copy_id,
                        placement=transform.compose(part.placement),
                        ref=ref,
                        inner=part.inner,
                    )
                )
    return copies, PatternCount(
        pattern_id=pattern_id,
        count=len(transforms) + 1,
        seed_hole=placed.seed_hole,
        warning_code=placed.warning.code if placed.warning else None,
        warning_message=placed.warning.message if placed.warning else None,
    )
