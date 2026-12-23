"""Mate-geometry-ref resolution — the item #3 seam (design ``assemblies.md``
§2.1, §4 step 2).

Item #2 proved the solver numerics against SYNTHETIC resolved geometry; this
module derives that same resolved geometry from REAL evaluated OCCT part bodies,
so the ``(point, normal)`` / ``(point, direction)`` pairs handed to
:class:`~geometry.assembly.protocol.SolverMate.geometry` come from the kernel,
not a test fixture. It reuses — never reimplements — the tiered resolvers
topological naming already ships, with the part's history-based face names, so
a mate follows a face or hole that a part edit MOVED (the named tier) exactly
as a feature's picked reference does (RESEARCH §21):

- a :class:`~loft_wire.assemblies.MateFaceRef` resolves through
  :func:`geometry.kernel.faces.resolve_face_plane` (the SAME machinery an
  ``on_face`` datum uses): the matched planar face's area centroid is a point ON
  the face and its deterministic plane's ``z_dir`` is the OUTWARD unit normal —
  the sign convention the solver's ``coincident`` residual expects (``flush`` ⇒
  ``n_a + n_b = 0``, the two outward normals anti-parallel, design §2.3).
- a :class:`~loft_wire.assemblies.MateAxisRef` on a cylindrical face resolves
  through :func:`geometry.kernel.cylinder_axis.resolve_cylinder_faces` to that
  face's own axis; one on a circular edge (``curve == "circle"``)
  resolves through :func:`geometry.kernel.edges.resolve_edge_durable`, then the
  circle's centre and axis direction come from the exact B-rep
  (``BRepAdaptor_Curve`` → ``gp_Circ``) — a hole rim or a shaft rim. The centre
  lies ON the axis line and the axis direction is the circle's normal, which is
  what ``concentric`` needs (its ± sense is resolved by the seed inside the
  solver, design §2.2).

All resolved geometry is in the instance's LOCAL part frame (the part body is
evaluated in its own frame); the solver transforms it to world by the instance's
pose for residual evaluation (design §2.3).

**Error posture — exactly-one-or-honest-error, mirroring the sketch/subshape
resolvers (§4 step 2).** A stale/ambiguous signature (zero or multiple matching
faces/edges), a non-circular edge where an axis is expected, or a ref to an
instance absent from the assembly is a malformed *input* — a clean
:class:`~geometry.assembly.protocol.AssemblyDefinitionError` (the solver's
exception-vs-status contract), never a crash or a wrong resolution. The
originating subshape error is chained (``from``) so a later evaluation layer (#5)
can still map it onto a per-mate ``subshape_unresolved`` / ``subshape_ambiguous``
code by inspecting ``__cause__``. A ``MateFaceRef`` carries a
``PlanarFaceSignature`` which is planar-only by construction, so a non-planar
face simply resolves to zero matches (an honest unresolved), never a wrong plane.

Determinism (RESEARCH §9): every routine is a pure function of the body — the
signature resolvers filter a deterministic enumeration, and the ``gp_Circ``
extraction is a fixed B-rep query — so the same body + ref yields identical
resolved geometry, and :func:`build_assembly_solve_input` emits mates in
``(order_index, mate_id)`` order regardless of input order.

The OCP wheel ships no type stubs, so the raw ``BRepAdaptor_Curve`` / ``gp_Circ``
calls are opaque to pyright; the directives scope that relaxation to this file
only, and the fully-typed resolved-geometry DTOs keep the boundary honest.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field

from build123d import GeomType, Vector
from loft_wire.assemblies import (
    LockMate,
    MateAxisRef,
    MateFaceRef,
    MateGeometryRef,
    MateParams,
    Placement,
    mate_instance_ids,
)
from loft_wire.geometry import Vec3
from loft_wire.joints import JointMate, JointOrigin
from loft_wire.signatures import CylindricalFaceSignature
from OCP.BRepAdaptor import BRepAdaptor_Curve

from geometry.assembly.joint_origins import FaceNames, resolve_joint_origin
from geometry.assembly.protocol import (
    AssemblyDefinitionError,
    AssemblySolveInput,
    ResolvedAxis,
    ResolvedFace,
    ResolvedFrame,
    ResolvedMateGeometry,
    SolverInstance,
    SolverMate,
)
from geometry.assembly.transform import Pose, as_vec3, as_vector
from geometry.kernel.cylinder_axis import resolve_cylinder_faces
from geometry.kernel.edges import resolve_edge_durable
from geometry.kernel.faces import (
    SubshapeAmbiguousError,
    SubshapeUnresolvedError,
    resolve_face_plane,
)
from geometry.kernel.types import BodyShape

# The stage-1 resolvers raise exactly these two on a zero/multiple match; both
# become AssemblyDefinitionError at this boundary (the solver's malformed-input
# contract), chaining the original so #5 can still recover the specific code.
_SUBSHAPE_ERRORS = (SubshapeUnresolvedError, SubshapeAmbiguousError)


@dataclass(frozen=True)
class ResolvableInstance:
    """One assembly instance as the resolver sees it: identity, its evaluated
    part BODY (a kernel solid, LOCAL frame), authored seed pose, grounded flag.

    Kernel-internal — the ``body`` is a build123d ``Shape`` (a single ``Solid``,
    or a ``Compound`` of a multi-body part's solids — multi-body §MB-0) and never
    crosses the service boundary (CLAUDE.md). The mate resolvers enumerate faces/
    edges across whatever the shape holds, so a mate against a multi-body part
    resolves against every subshape solid. The caller (evaluation #5) evaluates
    each unique part once and hands the same body to every instance of that part.

    **Rigid sub-assemblies.** A sub-assembly instance is one solver body with no
    B-rep of its own (``body`` None): a mate must name a PART inside it. Each
    such part is an extra resolvable OCCURRENCE (``build_assembly_solve_input``'s
    ``occurrences``) whose ``group_id`` is the sub-assembly instance it moves
    with and whose ``offset`` is its pose in that instance's frame; geometry
    resolved on the part is carried into the group frame, and the mate is
    re-addressed to the group (:func:`regroup_mate`).
    """

    instance_id: uuid.UUID
    body: BodyShape | None
    placement: Placement
    grounded: bool = False
    #: The part evaluation's history-based face names, aligned with
    #: ``body.faces()`` (:meth:`~geometry.features.evaluate.TreeEvaluation.face_names`).
    #: They enable the named tier, which carries a mate or joint through a part
    #: edit that moved its face or hole; ``None`` runs the geometric tiers only.
    face_names: FaceNames = field(default=None, compare=False)
    #: The solver body this occurrence moves with; ``None`` = itself.
    group_id: uuid.UUID | None = None
    #: This occurrence's pose in its group's frame; ``None`` = identity.
    offset: Pose | None = field(default=None, compare=False)

    @property
    def solver_id(self) -> uuid.UUID:
        """The solver instance whose pose places this occurrence."""
        return self.instance_id if self.group_id is None else self.group_id


@dataclass(frozen=True)
class ResolvableMate:
    """One authored mate plus the persisted-row identity the solver needs.

    ``order_index`` fixes the deterministic processing order and ``mate_id``
    names the mate in diagnosis — both come from the persisted mate row (design
    §1.5). ``mate`` is the validated discriminated union member.
    """

    mate_id: uuid.UUID
    order_index: int
    mate: MateParams


def _vec3(vector: Vector) -> Vec3:
    """A build123d ``Vector`` (instance-local mm) as a boundary :class:`Vec3`."""
    return Vec3(x=float(vector.X), y=float(vector.Y), z=float(vector.Z))


def _resolve_face(
    body: BodyShape, ref: MateFaceRef, face_names: FaceNames
) -> ResolvedFace:
    """Resolve a planar-face ref to ``(centroid point, outward unit normal)``.

    Delegates to the ``on_face`` datum's :func:`resolve_face_plane` (offset 0):
    the resolved plane's origin is the face area centroid (a point on the face)
    and its ``z_dir`` is the outward face normal (the sign the ``coincident``
    residual's ``flush`` expects). Exactly-one-or-error is enforced by the
    resolver; a zero/multiple match becomes :class:`AssemblyDefinitionError`.
    """
    try:
        plane = resolve_face_plane(body, ref.signature, 0.0, face_names=face_names)
    except _SUBSHAPE_ERRORS as exc:
        raise AssemblyDefinitionError(
            f"mate face ref for instance {ref.instance_id} did not resolve to "
            f"exactly one planar face: {exc}"
        ) from exc
    return ResolvedFace(point=_vec3(plane.origin), normal=_vec3(plane.z_dir))


def _resolve_axis(
    body: BodyShape, ref: MateAxisRef, face_names: FaceNames
) -> ResolvedAxis:
    """Resolve an axis ref to ``(point on the axis, axis unit direction)``.

    A cylindrical face gives its own axis, through the middle of the face; the
    pieces of a split bore share it, so they are not ambiguous here.

    For a circular edge, resolves the edge with :func:`resolve_edge_durable`
    (exactly-one-or-error, following a moved hole by its name), then requires it
    be a CIRCLE and reads the centre + axis direction from the exact B-rep
    (``BRepAdaptor_Curve`` → ``gp_Circ``). The centre lies on the axis line and
    the axis direction is the circle's normal — the ``concentric`` residual
    resolves the ± sense from the seed pose (design §2.2). A non-circular edge is
    a legible :class:`AssemblyDefinitionError`, never a wrong axis.
    """
    if isinstance(ref.signature, CylindricalFaceSignature):
        try:
            wall = resolve_cylinder_faces(body, ref.signature, face_names)[0]
        except _SUBSHAPE_ERRORS as exc:
            raise AssemblyDefinitionError(
                f"mate axis ref for instance {ref.instance_id}: {exc}"
            ) from exc
        return ResolvedAxis(
            point=_vec3((wall.start + wall.end) * 0.5), direction=_vec3(wall.direction)
        )
    try:
        edge = resolve_edge_durable(body, ref.signature, face_names=face_names).edge
    except _SUBSHAPE_ERRORS as exc:
        raise AssemblyDefinitionError(
            f"mate axis ref for instance {ref.instance_id} did not resolve to "
            f"exactly one edge: {exc}"
        ) from exc
    if edge.geom_type != GeomType.CIRCLE:
        raise AssemblyDefinitionError(
            f"mate axis ref for instance {ref.instance_id} resolved to a "
            f"{edge.geom_type.name.lower()} edge, not a circle; a v1 axis mate "
            "requires a circular edge (a hole/shaft rim)"
        )
    circle = BRepAdaptor_Curve(edge.wrapped).Circle()
    centre = circle.Location()
    direction = circle.Axis().Direction()
    return ResolvedAxis(
        point=Vec3(x=centre.X(), y=centre.Y(), z=centre.Z()),
        direction=Vec3(x=direction.X(), y=direction.Y(), z=direction.Z()),
    )


def resolve_mate_geometry(
    body: BodyShape, ref: MateGeometryRef, *, face_names: FaceNames = None
) -> ResolvedMateGeometry:
    """Resolve one :class:`MateGeometryRef` against a part body (LOCAL frame).

    A :class:`MateFaceRef` → :class:`ResolvedFace`; a :class:`MateAxisRef` →
    :class:`ResolvedAxis`. The single entry point #4/#5 call per mate slot.
    *face_names* (aligned with ``body.faces()``) enables the named tier.
    """
    if isinstance(ref, MateFaceRef):
        return _resolve_face(body, ref, face_names)
    return _resolve_axis(body, ref, face_names)


def _body_for(
    ref: MateGeometryRef | JointOrigin, body_of: dict[uuid.UUID, ResolvableInstance]
) -> tuple[ResolvableInstance, BodyShape]:
    """The evaluated instance (body and face names) a ref names, or a clean error.

    A ref to an instance absent from the assembly is malformed input — an
    :class:`AssemblyDefinitionError`, never a crash (design §4 step 2). So is a
    ref to a sub-assembly itself, which has no faces of its own.
    """
    inst = body_of.get(ref.instance_id)
    if inst is None:
        raise AssemblyDefinitionError(
            f"mate references unknown instance {ref.instance_id}"
        )
    if inst.body is None:
        raise AssemblyDefinitionError(
            f"mate references sub-assembly instance {ref.instance_id} itself; "
            "pick a face or edge of a part inside it"
        )
    return inst, inst.body


def _into_group(
    geometry: ResolvedMateGeometry, offset: Pose | None
) -> ResolvedMateGeometry:
    """Carry geometry resolved in a part's frame into its rigid group's frame."""
    if offset is None:
        return geometry

    def point(vec: Vec3) -> Vec3:
        return as_vec3(offset.apply_point(as_vector(vec)))

    def direction(vec: Vec3) -> Vec3:
        return as_vec3(offset.apply_direction(as_vector(vec)))

    if isinstance(geometry, ResolvedFace):
        return ResolvedFace(
            point=point(geometry.point), normal=direction(geometry.normal)
        )
    if isinstance(geometry, ResolvedAxis):
        return ResolvedAxis(
            point=point(geometry.point), direction=direction(geometry.direction)
        )
    return ResolvedFrame(
        origin=point(geometry.origin), z=direction(geometry.z), x=direction(geometry.x)
    )


def regroup_mate(
    mate: MateParams, body_of: dict[uuid.UUID, ResolvableInstance]
) -> MateParams:
    """*mate* re-addressed from the occurrences it names to their solver bodies.

    A joint to a part inside a rigid sub-assembly is solved as a joint to the
    sub-assembly (the part's geometry already carried into its frame); an id
    with no occurrence is left alone, so the solver's own unknown-instance
    guard still names it.
    """

    def solver_id(instance_id: uuid.UUID) -> uuid.UUID:
        inst = body_of.get(instance_id)
        return instance_id if inst is None else inst.solver_id

    if isinstance(mate, LockMate):
        return mate.model_copy(
            update={
                "a_instance_id": solver_id(mate.a_instance_id),
                "b_instance_id": solver_id(mate.b_instance_id),
            }
        )
    return mate.model_copy(
        update={
            "a": mate.a.model_copy(
                update={"instance_id": solver_id(mate.a.instance_id)}
            ),
            "b": mate.b.model_copy(
                update={"instance_id": solver_id(mate.b.instance_id)}
            ),
        }
    )


def _resolve_mate_pair(
    mate: MateParams, body_of: dict[uuid.UUID, ResolvableInstance]
) -> tuple[ResolvedMateGeometry, ResolvedMateGeometry] | None:
    """Resolve a mate's ``a``/``b`` slots into the solver's geometry pair.

    ``lock`` names instances directly (no picked geometry) and derives its
    target relative pose from the seeds inside the solver, so its geometry is
    ``None`` — but its two instances are still membership-checked here. Every
    other mate resolves both geometry-ref slots against the correct instance's
    body, in ``(a, b)`` order (the slot order the solver's residual expects).
    """
    if isinstance(mate, LockMate):
        for instance_id in mate_instance_ids(mate):
            if instance_id not in body_of:
                raise AssemblyDefinitionError(
                    f"lock mate references unknown instance {instance_id}"
                )
        return None
    if isinstance(mate, JointMate):
        return (_resolve_origin(mate.a, body_of), _resolve_origin(mate.b, body_of))
    return (_resolve_ref(mate.a, body_of), _resolve_ref(mate.b, body_of))


def _resolve_origin(
    origin: JointOrigin, body_of: dict[uuid.UUID, ResolvableInstance]
) -> ResolvedMateGeometry:
    inst, body = _body_for(origin, body_of)
    frame = resolve_joint_origin(body, origin, face_names=inst.face_names)
    return _into_group(frame, inst.offset)


def _resolve_ref(
    ref: MateGeometryRef, body_of: dict[uuid.UUID, ResolvableInstance]
) -> ResolvedMateGeometry:
    inst, body = _body_for(ref, body_of)
    resolved = resolve_mate_geometry(body, ref, face_names=inst.face_names)
    return _into_group(resolved, inst.offset)


def build_assembly_solve_input(
    instances: Sequence[ResolvableInstance],
    mates: Sequence[ResolvableMate],
    occurrences: Sequence[ResolvableInstance] = (),
) -> AssemblySolveInput:
    """Assemble the full :class:`AssemblySolveInput` from evaluated bodies + mates.

    Resolves every mate's ``a``/``b`` refs against the correct instance's part
    body (by ``instance_id``) into :class:`SolverMate.geometry` pairs, leaving
    ``lock`` mates' geometry ``None``. Mates are emitted in ``(order_index,
    mate_id)`` order so the output is deterministic regardless of input order
    (RESEARCH §9); the solver re-sorts by the same key.

    *instances* are the solver bodies; *occurrences* are the parts inside rigid
    sub-assemblies, which a mate may name but which move with their group (see
    :class:`ResolvableInstance`). Each emitted mate names solver bodies only.

    Raises:
        AssemblyDefinitionError: a duplicate instance id, a ref to an instance
            not in the assembly, a stale/ambiguous signature, or a non-circular
            edge where an axis is expected (design §4 step 2).
    """
    body_of: dict[uuid.UUID, ResolvableInstance] = {}
    for inst in [*instances, *occurrences]:
        if inst.instance_id in body_of:
            raise AssemblyDefinitionError(f"duplicate instance id {inst.instance_id}")
        body_of[inst.instance_id] = inst

    solver_instances = [
        SolverInstance(
            instance_id=inst.instance_id,
            grounded=inst.grounded,
            placement=inst.placement,
        )
        for inst in instances
    ]

    ordered = sorted(mates, key=lambda m: (m.order_index, str(m.mate_id)))
    solver_mates = [
        SolverMate(
            mate_id=m.mate_id,
            order_index=m.order_index,
            mate=regroup_mate(m.mate, body_of),
            geometry=_resolve_mate_pair(m.mate, body_of),
        )
        for m in ordered
    ]
    return AssemblySolveInput(instances=solver_instances, mates=solver_mates)
