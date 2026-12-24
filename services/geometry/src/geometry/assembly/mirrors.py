"""Mirror components: the twins a mirror places, after the solve
(ASM-MIRROR-COMPONENT).

A mirror (:mod:`loft_wire.component_mirrors`) reflects seed instances about a
plane. It is placed AFTER the mate solve (and after the component patterns),
from the seeds' solved poses, so a twin follows its seed's edits and moves the
way Fusion 360's mirrored components do. Twins are not solver bodies.

**Never an improper placement.** A reflection ``M = I - 2 n n^T`` has
determinant -1: applied to a placement it would turn the body inside out in a
STEP file and in the viewport's meshes. So with the seed's solved pose
``(R, t)``, its local axis ``e_k`` most aligned with the plane normal (``R^T n``,
the lowest index on a tie) and its local bounding-box centre ``c``, every twin
is placed by the PROPER rigid motion

    R' = M R D_k,    t' = M (R (2 c_k e_k) + t - p) + p

(``D_k`` reflects local axis ``k``; ``det R' = (-1)(-1) = +1``). That pose maps
the body reflected about its own plane ``x_k = c_k`` onto the exact mirror image
of the seed, for any body and any ``k``:

- a **mirrored copy** places the seed's own body there, which is the mirror
  image exactly when the body is symmetric about that plane (SolidWorks'
  bounding-box-centre copy orientation). So ``k`` is not assumed: each local
  axis, most aligned with the normal first, is tested by reflecting the body
  about its own mid-plane ``x_k = c_k`` and measuring the volume in one and not
  the other (two booleans; :data:`SYMMETRY_TOL`). The copy uses the first axis
  the body is symmetric about (a Z-shaped plate is symmetric only about its
  mid-thickness, so that is the axis its copy turns about). A body symmetric
  about none is never placed as if it were: it is reported in
  ``MirrorState.asymmetric`` and wants an opposite hand. A sub-assembly is
  tested the same way, as the compound of its parts in its own frame;
- an **opposite-hand version** places the body reflected about its own plane
  ``x = c_x`` (always local X, whatever the pose, so a part has ONE opposite
  hand: one body, mesh and STEP product however its twins are oriented). OCCT
  reflects with ``BRepBuilderAPI_Transform``, which reverses the faces, so the
  result is a valid solid of positive volume. It is a DERIVED part keyed
  ``<part_key>#opposite``, rebuilt with the source on every evaluation. Its mass
  properties are the source's, reflected (same volume, area and mass; the
  centroid reflected; the box unchanged, since it is reflected about its own
  centre).

A sub-assembly seed is mirrored as one rigid body: its twin's frame is the
seed's frame mirrored the same way (its box is the union of its parts' exact
boxes in its own frame), and each of its parts keeps its pose in that frame.
Opposite hands are for part seeds only.

Every failure is a typed per-mirror error and the mirror places nothing; the
rest of the assembly is unaffected (the never-500 posture of §4).

The OCP wheel ships no type stubs; the directives scope that to this file.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false

from __future__ import annotations

import re
import uuid
from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
from build123d import Compound, Location, Plane
from loft_wire.assemblies import MAX_ASSEMBLY_INSTANCES, occurrence_id
from loft_wire.component_mirrors import (
    EvaluatedMirror,
    MirrorCopyRef,
    MirrorFaceRef,
    MirrorOriginPlaneRef,
    MirrorState,
    mirror_copy_id,
)
from loft_wire.geometry import ShapeProperties, Vec3
from loft_wire.joints import JointOrigin
from numpy.typing import NDArray

from geometry.assembly.joint_origins import FaceNames, resolve_joint_origin
from geometry.assembly.protocol import AssemblyDefinitionError
from geometry.assembly.transform import Pose, as_vector, matrix_to_quat
from geometry.kernel.export import placement_trsf
from geometry.kernel.faces import SubshapeAmbiguousError
from geometry.kernel.tessellate import tessellate_glb
from geometry.kernel.types import BodyShape
from geometry.mesh_store import store_mesh_glb

Vector = NDArray[np.float64]

#: A copy's body counts as symmetric about a plane when the volume in it and
#: not in its reflection (and back) is at most this FRACTION of its volume.
#: Coincident booleans of a truly symmetric body measure exactly 0 on the
#: goldens; a 0.1 mm chamfer on one edge of a 10 mm cube is ~5e-4.
SYMMETRY_TOL = 1e-6

#: (seed key, axis) -> (box centre along the axis, symmetric about it).
SymmetryCache = dict[tuple[str, int], tuple[float, bool]]

_PLANE_NORMALS: dict[str, Vector] = {
    "xy": np.array([0.0, 0.0, 1.0], dtype=np.float64),
    "yz": np.array([1.0, 0.0, 0.0], dtype=np.float64),
    "zx": np.array([0.0, 1.0, 0.0], dtype=np.float64),
}

_INSTANCE_SUFFIX = re.compile(r"\s*<\d+>$")


@dataclass(frozen=True)
class MirrorSource:
    """One part a seed places, as a mirror reads it (service-internal)."""

    #: Its path below the seed instance (empty for a part seed).
    inner: tuple[uuid.UUID, ...]
    #: Its pose in the seed's frame (identity for a part seed).
    offset: Pose
    part_key: str
    body: BodyShape | None
    #: The part's own mass properties (its local box and centroid).
    properties: ShapeProperties | None


@dataclass(frozen=True)
class MirrorSeed:
    """One instance a mirror may reflect: its solved pose and its parts."""

    pose: Pose
    is_part: bool
    parts: tuple[MirrorSource, ...]
    #: What the seed instances (its part or sub-assembly key): seeds sharing
    #: it share their symmetry, measured once.
    key: str = ""


@dataclass(frozen=True)
class MirrorTarget:
    """A placed part a mirror plane may be picked on (service-internal)."""

    body: BodyShape | None
    placement: Pose
    face_names: Callable[[], FaceNames]


#: The local axis an opposite hand is reflected along (module docstring).
OPPOSITE_HAND_AXIS = 0


@dataclass(frozen=True)
class OppositeHand:
    """The derived part an opposite-hand twin places: the source part
    reflected about its own plane ``x = centre``."""

    source_key: str
    centre: float
    axis: int = OPPOSITE_HAND_AXIS

    @property
    def part_key(self) -> str:
        return opposite_hand_key(self.source_key)


@dataclass(frozen=True)
class MirrorTwin:
    """One part a mirror twin places (service-internal)."""

    occurrence_id: uuid.UUID
    path: tuple[uuid.UUID, ...]
    group_id: uuid.UUID
    placement: Pose
    ref: MirrorCopyRef
    #: The seed part this mirrors (its path below the seed instance).
    inner: tuple[uuid.UUID, ...]
    #: Set for an opposite-hand twin: the derived part it places.
    opposite: OppositeHand | None


class MirrorError(Exception):
    """A mirror that cannot be placed, with its typed code."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def opposite_hand_key(part_key: str) -> str:
    """The derived part key of *part_key*'s opposite hand."""
    return f"{part_key}#opposite"


def source_part_key(part_key: str) -> str:
    """The part key an (opposite-hand) part key derives from; itself otherwise."""
    return part_key.split("#", 1)[0]


def mirrored_name(name: str | None, opposite: bool) -> str | None:
    """A twin's name: "Crank arm <1> (mirror)" for a copy, and "Crank arm
    (opposite hand) <1>" for an opposite hand, so the STEP product (the name
    without its ``<n>``) names the derived part."""
    if name is None:
        return None
    if not opposite:
        return f"{name} (mirror)"
    match = _INSTANCE_SUFFIX.search(name)
    suffix = match.group(0) if match else ""
    base = name[: len(name) - len(suffix)] if suffix else name
    return f"{base} (opposite hand){suffix}"


def _reflection(normal: Vector) -> NDArray[np.float64]:
    return np.eye(3, dtype=np.float64) - 2.0 * np.outer(normal, normal)


def _unit(vec: Vector) -> Vector:
    norm = float(np.linalg.norm(vec))
    if norm == 0.0:
        raise MirrorError(
            "mirror_plane_degenerate",
            "The mirror plane has no direction. Pick another plane or a flat face.",
        )
    return vec / norm


def resolve_plane(
    evaluated: EvaluatedMirror, targets: dict[uuid.UUID, MirrorTarget]
) -> tuple[Vector, Vector]:
    """The mirror plane as a world point and unit normal."""
    plane = evaluated.mirror.plane
    if isinstance(plane, MirrorOriginPlaneRef):
        normal = _PLANE_NORMALS[plane.plane].copy()
        return normal * plane.offset_mm, normal
    assert isinstance(plane, MirrorFaceRef)
    target = targets.get(plane.instance_id)
    if target is None or target.body is None:
        raise MirrorError(
            "mirror_reference_missing",
            "The mirror plane was picked on a component that is missing or has no "
            "body. Pick the plane again.",
        )
    origin = JointOrigin(
        instance_id=plane.instance_id, kind="face_centre", signature=plane.signature
    )
    try:
        frame = resolve_joint_origin(
            target.body, origin, face_names=target.face_names()
        )
    except AssemblyDefinitionError as exc:
        code = (
            "subshape_ambiguous"
            if isinstance(exc.__cause__, SubshapeAmbiguousError)
            else "subshape_unresolved"
        )
        raise MirrorError(code, f"Mirror plane: {exc}") from exc
    point = target.placement.apply_point(as_vector(frame.origin))
    normal = target.placement.apply_direction(as_vector(frame.z))
    return point, _unit(normal)


def _moved(body: BodyShape, pose: Pose) -> BodyShape:
    trsf = placement_trsf(
        (float(pose.t[0]), float(pose.t[1]), float(pose.t[2])),
        (float(pose.q[0]), float(pose.q[1]), float(pose.q[2]), float(pose.q[3])),
    )
    return body.moved(Location(trsf))


def seed_body(seed: MirrorSeed) -> BodyShape | None:
    """The seed's geometry in its own frame: its part's body, or the compound
    of a sub-assembly's parts at their poses in it. None when a part of it has
    no body (nothing can be measured or verified)."""
    placed: list[BodyShape] = []
    for part in seed.parts:
        if part.body is None:
            return None
        placed.append(part.body if seed.is_part else _moved(part.body, part.offset))
    if not placed:
        return None
    return placed[0] if seed.is_part else Compound(placed)


def _box_centre(body: BodyShape | None, axis: int) -> float:
    """*body*'s exact box centre along *axis* (0 without a body)."""
    if body is None:
        return 0.0
    box = body.bounding_box(optimal=True)
    lo = (box.min.X, box.min.Y, box.min.Z)[axis]
    hi = (box.max.X, box.max.Y, box.max.Z)[axis]
    return 0.5 * (lo + hi)


def is_symmetric(body: BodyShape, axis: int, centre: float) -> bool:
    """Whether *body* is its own reflection about ``x_axis = centre``: the
    volume in one and not the other is within :data:`SYMMETRY_TOL` of its
    volume. A boolean the kernel cannot do counts as not symmetric."""
    try:
        reflected = opposite_hand_body(body, axis, centre)
        gap = float(body.cut(reflected).volume + reflected.cut(body).volume)
        volume = float(body.volume)
    except Exception:  # OCCT failure modes are not a stable taxonomy
        return False
    return gap <= SYMMETRY_TOL * max(volume, 1.0)


def copy_axis(
    seed: MirrorSeed, normal: Vector, cache: SymmetryCache
) -> tuple[int, float, bool]:
    """The local axis a copy of *seed* reflects along, its box centre on it,
    and whether the seed is symmetric about that plane (module docstring).

    The axes are tried most aligned with the plane *normal* first; the first
    the seed is symmetric about wins. With none, the most aligned one is
    returned with False. A part seed without a body is not flagged (its twin
    carries the part's own error); a sub-assembly with a bodiless part cannot
    be verified and is flagged.
    """
    local = np.abs(seed.pose.matrix().T @ normal)
    order = sorted(range(3), key=lambda k: (-float(local[k]), k))
    body = seed_body(seed)
    if body is None:
        return order[0], 0.0, seed.is_part and seed.parts[0].body is None
    for axis in order:
        found = cache.get((seed.key, axis))
        if found is None:
            centre = _box_centre(body, axis)
            found = (centre, is_symmetric(body, axis, centre))
            cache[(seed.key, axis)] = found
        if found[1]:
            return axis, found[0], True
    first = order[0]
    return first, cache[(seed.key, first)][0], False


def twin_pose(
    seed_pose: Pose, point: Vector, normal: Vector, axis: int, centre: float
) -> Pose:
    """The proper rigid pose of a seed's twin (module docstring)."""
    reflect = _reflection(normal)
    flip = np.ones(3, dtype=np.float64)
    flip[axis] = -1.0
    rotation = reflect @ seed_pose.matrix() @ np.diag(flip)
    shift = np.zeros(3, dtype=np.float64)
    shift[axis] = 2.0 * centre
    t = reflect @ (seed_pose.matrix() @ shift + seed_pose.t - point) + point
    return Pose(t=t, q=matrix_to_quat(rotation))


def expand_mirror(
    evaluated: EvaluatedMirror,
    seeds: dict[uuid.UUID, MirrorSeed],
    targets: dict[uuid.UUID, MirrorTarget],
    budget: int,
    symmetry: SymmetryCache | None = None,
) -> tuple[list[MirrorTwin], MirrorState]:
    """The parts *evaluated* adds, and its state, within *budget* parts.
    *symmetry* caches the copy symmetry tests across mirrors."""
    cache: SymmetryCache = {} if symmetry is None else symmetry
    mirror = evaluated.mirror
    mirror_id = evaluated.mirror_id
    opposite = set(mirror.opposite_hand_instance_ids)
    try:
        for seed_id in mirror.seed_instance_ids:
            seed = seeds.get(seed_id)
            if seed is None:
                raise MirrorError(
                    "mirror_seed_missing",
                    "A component picked for this mirror is no longer in the "
                    "assembly. Edit the mirror and pick its components again.",
                )
            if seed_id in opposite and not seed.is_part:
                raise MirrorError(
                    "mirror_opposite_hand_needs_part",
                    "Only a part can have an opposite-hand version. Mirror the "
                    "sub-assembly as a copy instead.",
                )
        adds = sum(len(seeds[s].parts) for s in mirror.seed_instance_ids)
        if adds > budget:
            raise MirrorError(
                "mirror_too_large",
                f"This mirror would add {adds} parts, and an assembly can place at "
                f"most {MAX_ASSEMBLY_INSTANCES}. Mirror fewer components.",
            )
        point, normal = resolve_plane(evaluated, targets)
    except MirrorError as exc:
        return [], MirrorState(
            mirror_id=mirror_id,
            placed=0,
            error_code=exc.code,
            error_message=exc.message,
        )
    twins: list[MirrorTwin] = []
    asymmetric: list[uuid.UUID] = []
    for seed_id in mirror.seed_instance_ids:
        seed = seeds[seed_id]
        hand = seed_id in opposite
        if hand:
            axis = OPPOSITE_HAND_AXIS
            centre = _box_centre(seed_body(seed), axis)
        else:
            axis, centre, symmetric = copy_axis(seed, normal, cache)
            if not symmetric:
                asymmetric.append(seed_id)
        pose = twin_pose(seed.pose, point, normal, axis, centre)
        copy_id = mirror_copy_id(mirror_id, seed_id)
        ref = MirrorCopyRef(
            mirror_id=mirror_id, seed_instance_id=seed_id, opposite_hand=hand
        )
        for part in seed.parts:
            path = (copy_id, *part.inner)
            twins.append(
                MirrorTwin(
                    occurrence_id=occurrence_id(path) if part.inner else copy_id,
                    path=path if part.inner else (),
                    group_id=copy_id,
                    placement=pose.compose(part.offset),
                    ref=ref,
                    inner=part.inner,
                    opposite=(
                        OppositeHand(source_key=part.part_key, centre=centre)
                        if hand
                        else None
                    ),
                )
            )
    return twins, MirrorState(
        mirror_id=mirror_id, placed=len(mirror.seed_instance_ids), asymmetric=asymmetric
    )


def _reflect_coordinate(vec: Vec3, axis: int, centre: float) -> Vec3:
    values = [vec.x, vec.y, vec.z]
    values[axis] = 2.0 * centre - values[axis]
    return Vec3(x=values[0], y=values[1], z=values[2])


def opposite_hand_properties(
    props: ShapeProperties, axis: int, centre: float
) -> ShapeProperties:
    """The source part's mass properties, reflected about ``x_axis = centre``:
    a reflection is an isometry, so volume, area, mass and topology are equal;
    the centroid (and centre of mass) reflect; the box, reflected about its
    own centre, is unchanged."""
    return props.model_copy(
        update={
            "centroid": _reflect_coordinate(props.centroid, axis, centre),
            "center_of_mass": (
                None
                if props.center_of_mass is None
                else _reflect_coordinate(props.center_of_mass, axis, centre)
            ),
        }
    )


def opposite_hand_body(body: BodyShape, axis: int, centre: float) -> BodyShape:
    """*body* reflected about its own plane ``x_axis = centre``."""
    origin = [0.0, 0.0, 0.0]
    origin[axis] = centre
    normal = [0.0, 0.0, 0.0]
    normal[axis] = 1.0
    return body.mirror(Plane(origin=tuple(origin), z_dir=tuple(normal)))


def opposite_hand_mesh(
    body: BodyShape, linear_deflection: float, *, twisted: bool
) -> str:
    """Tessellate and store an opposite-hand body: its content-addressed id."""
    glb, _stats = tessellate_glb(body, linear_deflection, twisted=twisted)
    return store_mesh_glb(glb)
