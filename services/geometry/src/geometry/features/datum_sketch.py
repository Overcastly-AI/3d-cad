"""Datum planes and sketches: the features that produce INPUT geometry.

Neither is body-affecting (§4.3). This module also owns the resolvers their
consumers share: a sketch's plane (:func:`resolve_sketch_plane`), a picked planar
face as a plane (the ``on_face`` datum, midplane sides and the Hole's placement
face), and a solved sketch's closed profile as a kernel face (extrude, revolve,
sweep and the sheet-metal base flange).
"""

import uuid

from build123d import Face, Plane, Vector
from loft_wire.features import (
    DatumAlongPathParams,
    DatumAngleParams,
    DatumFeature,
    DatumMidplaneParams,
    DatumOffsetFromParams,
    DatumOffsetParams,
    DatumOnFaceParams,
    DatumPlaneRef,
    EvaluatedFeatureInput,
    FeatureError,
    FeatureRef,
    SketchFeature,
    SubshapeRef,
)
from loft_wire.geometry import Vec3
from loft_wire.seated_face import SeatedFace
from loft_wire.sketch import (
    AngleConstraint,
    SketchConstraintDiagnosis,
    SketchDefinition,
    classify_overconstraint,
)

from geometry.features.datum_angle import resolve_angle_plane
from geometry.features.owner import face_owner_body_id
from geometry.features.pipe import resolve_along_path_plane
from geometry.features.sketch_projection import project_entities
from geometry.features.state import (
    EvaluationState,
)
from geometry.kernel import (
    DATUM_PLANES,
    ProfileNotClosedError,
    ProfileUnsupportedError,
    SubshapeAmbiguousError,
    SubshapeUnresolvedError,
    build_datum_plane,
    build_profile_face,
    build_profile_faces,
    midplane_between,
    offset_plane,
    resolve_face_seat,
)
from geometry.sketch import (
    PlanegcsSketchSolver,
    SketchDefinitionError,
    SketchSolver,
    SolvedSketch,
)
from geometry.sketch.expression import evaluate_driving_dimensions
from geometry.sketch.overdefined import diagnose_overdefinition

#: The solver backend, typed as the protocol (RESEARCH §2 guardrail: callers
#: never import a solver package). ``PlanegcsSketchSolver`` is stateless —
#: every solve builds a fresh system — so one shared instance is safe.
_SOLVER: SketchSolver = PlanegcsSketchSolver()


def resolve_sketch_plane(
    ref: DatumPlaneRef | FeatureRef, state: EvaluationState
) -> Plane | FeatureError:
    """Map a sketch's plane reference to one concrete :class:`~build123d.Plane`.

    The DRY funnel (docs/design/datum-planes.md §3a): a :class:`DatumPlaneRef`
    (one of the three origin datums) maps by name through :data:`DATUM_PLANES`;
    a :class:`FeatureRef` resolves to a ``datum`` feature's plane recorded
    earlier in this pass. Every downstream builder (profile/path/loft rail,
    revolve axis) takes the resolved plane, so the name→Plane lookup lives here
    once instead of per caller. A FeatureRef that does not resolve to a datum
    plane of this prefix (defined later, deleted, rolled back, or a non-datum
    feature) is a ``reference_unresolved`` error pinned to the referenced
    feature (§6) — documents rejects it at write time, but geometry re-checks
    because it must not trust its callers.
    """
    if isinstance(ref, DatumPlaneRef):
        return DATUM_PLANES[ref.plane]
    return _resolve_datum_feature_plane(ref, state, role="The sketch's plane")


def _resolve_datum_feature_plane(
    ref: FeatureRef, state: EvaluationState, *, role: str
) -> Plane | FeatureError:
    """Resolve a FeatureRef to an EARLIER ``datum`` feature's resolved plane.

    The one datum-feature lookup every plane-consuming slot funnels through
    (sketch plane, chained-offset base, midplane side — CLAUDE.md DRY rule):
    ``state.datum_planes`` holds ONLY the datums already evaluated ``ok`` in
    this prefix, so a self reference, a forward reference, a rolled-back /
    deleted datum, or a non-datum target all MISS the same way — one honest
    ``reference_unresolved`` pinned to the referenced id, and structurally NO
    recursion (a dict lookup of an already-resolved plane; datum-planes §6/§7).
    Documents rejects these at write time (strict-backward + the slot's
    ``allowed_types``); geometry re-checks because it must not trust callers.
    *role* names the failing slot in the message.
    """
    plane = state.datum_planes.get(ref.feature_id)
    if plane is None:
        return FeatureError(
            code="reference_unresolved",
            message=(
                f"{role} is not a usable plane: it was removed, suppressed, failed, "
                "or comes later in the tree. Pick another plane."
            ),
            upstream_feature_id=ref.feature_id,
        )
    return plane


def _resolve_face_datum_plane(
    face: SubshapeRef,
    offset_mm: float,
    state: EvaluationState,
    *,
    body_id: uuid.UUID | None = None,
) -> Plane | FeatureError:
    """The plane half of :func:`_resolve_face_seat`."""
    seat = _resolve_face_seat(face, offset_mm, state, body_id=body_id)
    return seat if isinstance(seat, FeatureError) else seat[0]


def _resolve_face_seat(
    face: SubshapeRef,
    offset_mm: float,
    state: EvaluationState,
    *,
    body_id: uuid.UUID | None = None,
) -> tuple[Plane, Vector] | FeatureError:
    """Resolve a stage-1 face reference to the face's (offset) sketch plane
    and the face's center.

    The shared face half of the datum resolvers (``on_face`` datum + midplane
    face sides — one taxonomy, datum-planes §7): no prior body, or a signature
    that no longer matches, is ``subshape_unresolved``; a congruent twin is
    ``subshape_ambiguous`` (refuse to guess — determinism, topo-naming §7.2).
    Errors pin the named body feature as the upstream cause. The face is
    resolved on the body that owns it (:func:`face_owner_body_id`,
    HOLE-ACTIVE-BODY), or on body *body_id* when the caller already found it.
    """
    if body_id is None:
        owner = face_owner_body_id(face, state)
        if isinstance(owner, FeatureError):
            return owner
        body_id = owner
    active = None if body_id is None else state.bodies[body_id]
    if active is None or body_id is None:
        return FeatureError(
            code="subshape_unresolved",
            message=(
                "This plane sits on a face, but there is no body before it. Move "
                "it after the feature that makes the body."
            ),
            upstream_feature_id=face.feature_id,
        )
    try:
        return resolve_face_seat(
            active,
            face.selector.signature,
            offset_mm,
            tally=state.subshape_tally,
            face_names=state.body_face_names(body_id),
        )
    except SubshapeUnresolvedError as exc:
        return FeatureError(
            code="subshape_unresolved",
            message=str(exc),
            upstream_feature_id=face.feature_id,
        )
    except SubshapeAmbiguousError as exc:
        return FeatureError(
            code="subshape_ambiguous",
            message=str(exc),
            upstream_feature_id=face.feature_id,
        )


def _resolve_plane_side(
    ref: DatumPlaneRef | FeatureRef | SubshapeRef, state: EvaluationState, *, role: str
) -> Plane | FeatureError:
    """Resolve one midplane side (or an angle datum's reference) to a plane.

    Datum-planes §7a; the ``angle`` datum's reference takes the same three
    forms, so it resolves here too (*role* names the slot in the message).

    Reuses the existing funnels — an origin datum name maps through
    :data:`DATUM_PLANES`, a ``datum`` FeatureRef through
    :func:`_resolve_datum_feature_plane`, a picked planar face through
    :func:`_resolve_face_datum_plane` (offset 0: the side IS the face's plane)
    — so a midplane introduces no new reference semantics, only a new consumer.
    """
    if isinstance(ref, DatumPlaneRef):
        return DATUM_PLANES[ref.plane]
    if isinstance(ref, FeatureRef):
        return _resolve_datum_feature_plane(ref, state, role=role)
    assert isinstance(ref, SubshapeRef)  # closed union
    return _resolve_face_datum_plane(ref, 0.0, state)


def _evaluate_datum(
    item: EvaluatedFeatureInput, state: EvaluationState
) -> FeatureError | None:
    """Resolve one datum plane — offset, on-face, chained, midplane, angle or
    along a path.

    Not body-affecting: whatever the kind, the resolved plane is recorded under
    the feature id for a later consumer (a sketch's plane FeatureRef, another
    datum's base, a midplane side) to resolve against. Per kind
    (docs/design/datum-planes.md §3/§7/§7a):

    * ``offset`` — an origin datum slid ``offset_mm`` along its normal with an
      optional ``flip``; TOTAL, never errors (a non-finite offset is a
      parse-time 422).
    * ``offset_from`` — an EARLIER datum feature's resolved plane slid along
      ITS normal (chaining). The only failure is the base reference: a self /
      forward / missing / non-datum base is ``reference_unresolved`` (a dict
      miss — never a recursion). Given a resolved base it is as total as
      ``offset``.
    * ``on_face`` — adopts the plane of a PLANAR face of the CURRENT body,
      named by a stage-1 :class:`SubshapeRef` signature, plus an optional
      offset; fails ``subshape_unresolved`` / ``subshape_ambiguous``
      (:func:`_resolve_face_datum_plane`).
    * ``midplane`` — bisects two resolved side planes
      (:func:`midplane_between`, the documented parallel/angular/identical
      conventions). TOTAL over resolved sides; each side fails with its own
      funnel's taxonomy (:func:`_resolve_plane_side`).
    * ``angle`` — a plane through a line, turned from a reference plane
      (:func:`~geometry.features.datum_angle.resolve_angle_plane`); the
      reference resolves like a midplane side, the line through its own
      typed funnel.
    * ``along_path`` — a plane normal to a picked curve at a point along it
      (:func:`~geometry.features.pipe.resolve_along_path_plane`).
    """
    feature = item.feature
    assert isinstance(feature, DatumFeature), "registry dispatches on type='datum'"
    params = feature.params
    if isinstance(params, DatumOffsetParams):
        state.datum_planes[item.id] = build_datum_plane(
            params.base, params.offset_mm, params.flip
        )
        return None

    if isinstance(params, DatumOffsetFromParams):
        parent = _resolve_datum_feature_plane(
            params.base, state, role="The plane this one is offset from"
        )
        if isinstance(parent, FeatureError):
            return parent
        state.datum_planes[item.id] = offset_plane(
            parent, params.offset_mm, params.flip
        )
        return None

    if isinstance(params, DatumMidplaneParams):
        side_a = _resolve_plane_side(params.a, state, role="The midplane's first side")
        if isinstance(side_a, FeatureError):
            return side_a
        side_b = _resolve_plane_side(params.b, state, role="The midplane's second side")
        if isinstance(side_b, FeatureError):
            return side_b
        state.datum_planes[item.id] = midplane_between(side_a, side_b, params.flip)
        return None

    if isinstance(params, DatumAngleParams):
        reference = _resolve_plane_side(
            params.reference, state, role="The plane's reference"
        )
        if isinstance(reference, FeatureError):
            return reference
        angled = resolve_angle_plane(params, reference, state)
        if isinstance(angled, FeatureError):
            return angled
        state.datum_planes[item.id] = angled
        return None

    if isinstance(params, DatumAlongPathParams):
        along = resolve_along_path_plane(params, state)
        if isinstance(along, FeatureError):
            return along
        state.datum_planes[item.id] = along
        return None

    assert isinstance(params, DatumOnFaceParams)  # closed union
    seat = _resolve_face_seat(params.face, params.offset_mm, state)
    if isinstance(seat, FeatureError):
        return seat
    plane, center = seat
    state.datum_planes[item.id] = plane
    state.seated_face = SeatedFace(
        origin=_vec3(plane.origin), normal=_vec3(plane.z_dir), center=_vec3(center)
    )
    return None


def _vec3(v: Vector) -> Vec3:
    return Vec3(x=v.X, y=v.Y, z=v.Z)


def _over_defined_error(
    params: SketchDefinition, conflicting: list[int]
) -> FeatureError:
    """The conflict in the user's terms: its sizes, then its relations."""
    sizes: list[str] = []
    relations: list[str] = []  # each kind once: "vertical" six times says less
    values = evaluate_driving_dimensions(params.constraints)
    for index in conflicting:
        constraint = params.constraints[index]
        value = values.get(index)
        if value is None:
            kind = constraint.kind.replace("_", " ")
            if kind not in relations:
                relations.append(kind)
        elif isinstance(constraint, AngleConstraint):
            sizes.append(f"{value:.4g}\N{DEGREE SIGN}")
        else:
            sizes.append(f"{value:.6g} mm")
    named: list[str] = []
    for noun, members in (("dimension", sizes), ("relation", relations)):
        if members:
            plural = "s" if len(members) > 1 else ""
            named.append(f"the {noun}{plural} {', '.join(members)}")
    what = " and ".join(named)
    if len(conflicting) == 1:
        problem = f"The sketch is over-defined: {what} cannot hold."
        fix = "Delete it, or make it driven if it is a dimension."
    else:
        problem = f"The sketch is over-defined: {what} cannot all hold."
        fix = "Delete one of them, or make a dimension driven."
    return FeatureError(
        code="sketch_conflicting",
        message=f"{problem} {fix}",
        sketch_diagnosis=SketchConstraintDiagnosis(
            classification="conflicting",
            removable=False,
            conflicting_constraints=conflicting,
            message=problem,
            suggested_fix=fix,
        ),
    )


def _evaluate_sketch(
    item: EvaluatedFeatureInput, state: EvaluationState
) -> FeatureError | None:
    """Solve one sketch feature (not body-affecting, §4.3).

    Solver *outcomes* follow the ``SketchSolver`` contract: statuses that
    carry a solved model (converged / underconstrained / consistent
    overconstrained) are ``ok`` — the diagnosis rides in the solved payload
    for the sketcher UI (§7.10) — while statuses with no usable solution
    (conflicting / diverged) map to per-feature errors, never exceptions.

    The sketch's plane reference (an origin datum or a ``datum`` feature) is
    resolved to a concrete plane through :func:`resolve_sketch_plane` FIRST — a
    bad plane reference is a ``reference_unresolved`` error before the solve.
    Then every projected entity is re-projected from the body at this tree
    position (:func:`~geometry.features.sketch_projection.project_entities`);
    a sick one keeps its stored coordinates and is reported in the payload's
    ``projections``, never as an error (Fusion 360's sick projection).
    """
    feature = item.feature
    assert isinstance(feature, SketchFeature), "registry dispatches on type='sketch'"

    plane = resolve_sketch_plane(feature.params.plane, state)
    if isinstance(plane, FeatureError):
        return plane

    # Projected entities follow their body edges BEFORE the solve, so what
    # hangs off them follows too; one that cannot is sick, never an error.
    params, projections = project_entities(feature.params, plane, state)
    if state.subshape_tally.strict:
        # The body lacks a failed feature (RESEARCH §39), so a lost edge may only
        # be missing with it: wait, rather than build on the last coordinates.
        linked = {
            entity.id
            for entity in feature.params.entities
            if entity.projection is not None and entity.projection.edge is not None
        }
        if any(p.state == "sick" and p.entity in linked for p in projections):
            return FeatureError(
                code="subshape_unresolved",
                message=(
                    "A projected edge of this sketch is no longer on the body. "
                    "Project it again."
                ),
            )

    try:
        # SketchParamsV1 extends SketchDefinition (py-kit): the validated
        # params ARE the solver input — statically-malformed sketches never
        # reach this point, they are 422 request-validation failures (§4.3:
        # the envelope owns transport/validation failures of the call).
        solved = _SOLVER.solve(params)
    except SketchDefinitionError as exc:
        # Malformed definition (bad reference, wrong point name, degenerate
        # geometry) — same failure class as a validation error.
        return FeatureError(code="sketch_invalid", message=str(exc))

    if solved.status in ("conflicting", "diverged"):
        # Name what cannot hold together, not just that something cannot.
        group = diagnose_overdefinition(params, solved.conflicting_constraints)
        if group is not None and group.constraints:
            return _over_defined_error(params, group.constraints)
    if solved.status == "conflicting":
        return FeatureError(
            code="sketch_conflicting",
            message=(
                "This sketch cannot be solved: some of its constraints contradict "
                "each other. Open the sketch, then remove or edit one of the "
                "flagged constraints."
            ),
            sketch_diagnosis=classify_overconstraint(solved),
        )
    if solved.status == "diverged":
        return FeatureError(
            code="sketch_diverged",
            message=(
                "This sketch did not solve, and no single constraint was found at "
                "fault. Open it and undo the last change, or drag the shape closer "
                "to its dimensions."
            ),
        )

    state.solved_sketches[item.id] = solved
    state.sketch_planes[item.id] = plane
    if projections:
        state.sketch_projections[item.id] = projections
    return None


def _resolve_solved_profile(
    profile: FeatureRef, state: EvaluationState
) -> tuple[Plane, SolvedSketch] | FeatureError:
    """Resolve a profile FeatureRef to its ``(plane, solved sketch)``.

    The reference-resolution front half shared by :func:`_resolve_profile_face`
    (single region — add/revolve/loft/sweep) and :func:`_resolve_profile_faces`
    (N disjoint cut regions — CLAUDE.md DRY rule): it re-checks the §2.2
    reference rule (documents enforces it at write time; geometry must not trust
    its callers). Anything not an ok sketch of this prefix (unknown id,
    non-sketch feature, or a sketch the strict-prefix rule never reached)
    resolves to a ``reference_unresolved`` error pinned to the upstream id.
    """
    profile_id = profile.feature_id
    solved = state.solved_sketches.get(profile_id)
    plane = state.sketch_planes.get(profile_id)
    if solved is None or plane is None:
        return FeatureError(
            code="reference_unresolved",
            message=(
                "The profile sketch is missing, suppressed, failed, or later in "
                "the tree. Fix that sketch, or pick another profile."
            ),
            upstream_feature_id=profile_id,
        )
    return plane, solved


def _profile_build_error(exc: Exception, profile_id: uuid.UUID) -> FeatureError:
    """Map a profile-builder exception onto its per-feature error code.

    Single mapping point (CLAUDE.md DRY rule) for both profile resolvers:
    ``ProfileNotClosedError``/``ProfileUnsupportedError`` from the shared
    profile builders become per-feature errors pinned to the upstream sketch.
    """
    if isinstance(exc, ProfileNotClosedError):
        return FeatureError(
            code="profile_not_closed", message=str(exc), upstream_feature_id=profile_id
        )
    assert isinstance(exc, ProfileUnsupportedError)
    return FeatureError(
        code="profile_unsupported", message=str(exc), upstream_feature_id=profile_id
    )


def _resolve_profile_face(
    profile: FeatureRef, state: EvaluationState
) -> tuple[Face, Plane, SolvedSketch] | FeatureError:
    """Resolve a profile FeatureRef to its ``(face, plane, solved sketch)``.

    The shared front half of every SINGLE-region body-affecting feature that
    consumes a sketch profile (extrude-add, revolve, loft, sweep — CLAUDE.md DRY
    rule): reference-resolves through :func:`_resolve_solved_profile`, then
    builds the single closed profile face through the shared
    :func:`build_profile_face` (construction geometry excluded there). Disjoint
    loops are a multi-body sketch and stay a ``profile_unsupported`` error here
    — the multi-region relaxation is CUT-only (:func:`_resolve_profile_faces`).
    """
    resolved = _resolve_solved_profile(profile, state)
    if isinstance(resolved, FeatureError):
        return resolved
    plane, solved = resolved
    try:
        face = build_profile_face(plane, solved.entities)
    except (ProfileNotClosedError, ProfileUnsupportedError) as exc:
        return _profile_build_error(exc, profile.feature_id)
    return face, plane, solved


def _resolve_profile_faces(
    profile: FeatureRef, state: EvaluationState
) -> tuple[list[Face], Plane] | FeatureError:
    """Resolve a profile FeatureRef to its ``(region faces, plane)`` for a CUT.

    The multi-region sibling of :func:`_resolve_profile_face`, used ONLY by the
    subtractive extrude path (§4.3): N disjoint closed loops resolve to N
    independent removal regions through :func:`build_profile_faces` — no shared
    outer boundary required. A single-region sketch (one loop, or one outer
    boundary + interior holes) resolves to a one-element list byte-identical to
    the single-face path, so the plate-with-holes cut is unchanged.
    """
    resolved = _resolve_solved_profile(profile, state)
    if isinstance(resolved, FeatureError):
        return resolved
    plane, solved = resolved
    try:
        faces = build_profile_faces(plane, solved.entities)
    except (ProfileNotClosedError, ProfileUnsupportedError) as exc:
        return _profile_build_error(exc, profile.feature_id)
    return faces, plane
