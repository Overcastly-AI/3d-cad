"""Sketch-based solids: extrude (add and cut), revolve, sweep and loft.

Each builds a tool solid from solved sketch geometry and applies it through the
shared body ops of :mod:`geometry.features.state`: the merge-aware add, or a cut
of the bodies its Objects To Cut names (:mod:`geometry.features.cut_scope`; the
active body for a cut stored without ``cut_bodies``).
"""

# Underscore names are private to the geometry.features package rather than to
# one module, so importing them from a sibling module is intended.
# pyright: reportPrivateUsage=false

import uuid
from collections.abc import Sequence

from build123d import Face, Plane, Solid, Vertex, Wire
from loft_wire.cut_bodies import CutBodies
from loft_wire.extrude_extent import UNTIL_EXTENTS
from loft_wire.features import (
    EvaluatedFeatureInput,
    ExtrudeFeature,
    ExtrudeParamsV1,
    FeatureError,
    FeatureRef,
    LoftFeature,
    RevolveFeature,
    SweepFeature,
    SweepParamsV1,
)
from loft_wire.sketch import Point2D

from geometry.features.cut_scope import cut_one_tool, cut_scoped_bodies
from geometry.features.datum_sketch import (
    _profile_build_error,
    _resolve_plane_side,
    _resolve_profile_face,
    _resolve_profile_faces,
    _resolve_solved_profile,
)
from geometry.features.naming_hooks import prism_names, region_rank, swept_names
from geometry.features.state import (
    EvaluationState,
    InvalidBodyError,
    _add_body,
)
from geometry.features.sweep_names import (
    sweep_names,
    trimmed_names,
    trimmed_once_nameless,
    twisted_names,
)
from geometry.kernel import (
    AxisIntersectsProfileError,
    AxisNotInSketchPlaneError,
    BooleanError,
    CutRemovedNothingError,
    DisjointAddError,
    LoftError,
    NoAxisError,
    PathCornerError,
    PathEmptyError,
    PathNotConnectedError,
    ProfileNotClosedError,
    ProfileUnsupportedError,
    RevolveError,
    SweepError,
    TwistError,
    TwistPathError,
    build_loft_section,
    build_path_wire,
    build_revolve_profile_faces,
    check_axis_clears_profile,
    check_regions_apart,
    combine_body_measured,
    extrude_face,
    loft_sections,
    resolve_revolve_axis,
    revolve_face,
    sweep_profile,
    symmetric_start,
    twisted_extrude_face,
    twisted_sweep_face,
)
from geometry.kernel.extrude_until import (
    ExtentFaceUnreachableError,
    ExtentNoNextError,
    UntilSolid,
    through_all,
    to_next,
    to_plane,
)
from geometry.kernel.face_lineage import first_id
from geometry.kernel.naming import NameHook, OpHistory
from geometry.kernel.sweep_check import SweepSelfIntersectingError
from geometry.kernel.tool_ends import ToolEnds, ends_along


def _evaluate_extrude(
    item: EvaluatedFeatureInput, state: EvaluationState
) -> FeatureError | None:
    """Extrude an earlier sketch's profile and boolean it against the body.

    The first **body-affecting** handler (§4.3): profile → closed-wire check
    → prism along the sketch plane normal (``direction: normal|reverse``) →
    ``add``/``cut`` against the prior body. Kernel failures surface as the
    design's error codes (``profile_not_closed``, ``boolean_failed``, …),
    pinned to this feature; the active body is only replaced on success.
    """
    feature = item.feature
    assert isinstance(feature, ExtrudeFeature), "registry dispatches on type='extrude'"
    params = feature.params
    reverse = params.direction == "reverse"

    if params.operation == "cut":
        return _evaluate_extrude_cut(item.id, params, state, reverse)

    # ADD: one closed region (one loop, or one outer boundary + interior
    # holes) takes the single-region path, unchanged; several disjoint regions
    # take _evaluate_extrude_regions (MULTI-PROFILE-EXTRUDE).
    resolved = _resolve_profile_faces(params.profile, state)
    if isinstance(resolved, FeatureError):
        return resolved
    faces, plane = resolved
    if len(faces) > 1:
        return _evaluate_extrude_regions(item.id, params, state, faces, plane, reverse)
    built = _region_tools(item.id, params, state, faces, plane, reverse, region=False)
    if isinstance(built, FeatureError):
        return built
    (tool,), (generated,) = built
    return _add_body(item, state, tool, merge=params.merge, generated=generated)


def _region_tools(
    feature_id: uuid.UUID,
    params: ExtrudeParamsV1,
    state: EvaluationState,
    faces: list[Face],
    plane: Plane,
    reverse: bool,
    *,
    region: bool,
) -> tuple[list[Solid], list[NameHook]] | FeatureError:
    """The solid each profile region sweeps to under the row's ``extent``, and
    its naming hook, in the order of *faces*.

    THE one extent switch for the add, the multi-region add and the cut.
    ``one_side`` and ``symmetric`` build exactly as before (a symmetric
    extrude starts half its depth behind the sweep and runs the whole depth
    in the row's own sense, :func:`symmetric_start`). The other four
    (EXTRUDE-EXTENTS) ask :mod:`geometry.kernel.extrude_until` per region: a
    trimmed prism keeps a blind extrude's names, its cut end being the ``end``.
    """
    solved = state.solved_sketches[params.profile.feature_id]
    if params.extent in UNTIL_EXTENTS:
        return _until_tools(feature_id, params, state, faces, plane, reverse, region)
    if params.extent == "symmetric":
        # Every region slides by the same half depth; `plane` slides once, last.
        faces = [
            symmetric_start(f, plane, params.distance_mm, reverse)[0] for f in faces
        ]
        half = params.distance_mm / 2.0
        plane = plane.offset(half if reverse else -half)
    tools: list[Solid] = []
    hooks: list[NameHook] = []
    for face in faces:
        history = OpHistory()
        tool = _extrude_tool(face, plane, params, reverse, history)
        if isinstance(tool, FeatureError):
            return tool
        tools.append(tool)
        hooks.append(
            twisted_names(
                feature_id, history, tool, plane, solved.entities, region=region
            )
            if params.is_twisted
            else prism_names(feature_id, history, plane, solved.entities, region=region)
        )
    return tools, hooks


def _until_tools(
    feature_id: uuid.UUID,
    params: ExtrudeParamsV1,
    state: EvaluationState,
    faces: list[Face],
    plane: Plane,
    reverse: bool,
    region: bool,
) -> tuple[list[Solid], list[NameHook]] | FeatureError:
    """:func:`_region_tools` for Through All, To Next and To Face.

    Through All and To Next measure against every current body (Fusion's All
    goes through the whole part); To Face resolves its target through the
    midplane side's funnel (:func:`_resolve_plane_side`: an origin plane, a
    datum, or a picked planar face by its stable reference)."""
    solved = state.solved_sketches[params.profile.feature_id]
    bodies = list(state.bodies.values())
    target: Plane | None = None
    if params.extent == "to_face":
        assert params.to_face is not None  # the wire requires it with to_face
        resolved = _resolve_plane_side(params.to_face, state, role="To Face")
        if isinstance(resolved, FeatureError):
            return resolved
        target = resolved
    elif params.extent == "to_next" and not bodies:
        return FeatureError(
            code="extent_no_next",
            message="To Next needs a body to extrude up to; there is none yet.",
        )
    tools: list[Solid] = []
    hooks: list[NameHook] = []
    trimmed: list[NameHook] = []
    for face in faces:
        try:
            if params.extent == "to_face":
                assert target is not None
                until = to_plane(face, plane, target)
            elif params.extent == "to_next":
                until = to_next(
                    face, plane, reverse, bodies, leaving=params.operation == "cut"
                )
            else:
                both = params.extent == "through_all_both"
                until = through_all(face, plane, reverse, bodies, both=both)
        except ExtentNoNextError as exc:
            return FeatureError(code="extent_no_next", message=str(exc))
        except ExtentFaceUnreachableError as exc:
            return FeatureError(code="extent_face_unreachable", message=str(exc))
        if isinstance(until, UntilSolid):
            tools.append(until.solid)
            hooks.append(
                trimmed_names(feature_id, until, plane, solved.entities, region=region)
            )
            trimmed.append(hooks[-1])
            continue
        history = OpHistory()
        tools.append(
            extrude_face(
                until.face, until.plane, until.distance, until.reverse, history=history
            )
        )
        hooks.append(
            prism_names(
                feature_id, history, until.plane, solved.entities, region=region
            )
        )
    state.once_nameless |= trimmed_once_nameless(feature_id, trimmed, len(faces))
    return tools, hooks


def region_body_id(feature_id: uuid.UUID, key: str | None, place: int) -> uuid.UUID:
    """The body id of a NEW BODY extrude's or revolve's region after the first.

    The first region (the one drawn first, :func:`region_rank`) keeps the
    feature's own id, so a one-region extrude's body, and the body a user had
    before drawing a second region, keep their identity, renames and material.
    Each other region is a UUIDv5 of the feature and its smallest entity id:
    the same sketch gives the same ids on every rebuild and server, and an
    edit that keeps the region's entities keeps its body (and its name). A
    region with an unclaimed edge falls back to its place in that order.

    On a copy of a part the feature is the ORIGINAL's (``naming_id``), so the
    body keeps its id, and with it the material, name and colors stored by that
    id (DUPLICATE-REGION-BODIES). A body id is unique within its part only.
    """
    tag = f"region:{key}" if key is not None else f"region#{place}"
    return uuid.uuid5(first_id(feature_id), tag)


def _evaluate_extrude_regions(
    feature_id: uuid.UUID,
    params: ExtrudeParamsV1,
    state: EvaluationState,
    faces: list[Face],
    plane: Plane,
    reverse: bool,
) -> FeatureError | None:
    """ADD several disjoint profile regions in one extrude (MULTI-PROFILE-EXTRUDE).

    Fusion 360 and SolidWorks pick several closed areas for one extrude:

    * **Join** (``merge`` with an active body) fuses every region into the
      active body. Each region must meet the body: one that lands clear of it
      would float as a separate lump, so it is ``join_off_body`` naming the
      region (Fusion makes such a region a new body; the user should say so).
    * **New Body** (``merge=False``), or the first body of the part, makes ONE
      BODY PER REGION, as both do. Bodies are created in the order the regions
      were drawn; ids per :func:`region_body_id`. The first stays active.

    Regions that cross or touch are refused (:func:`check_regions_apart`).
    The state changes only once every region succeeded (§4.3).
    """
    solved = state.solved_sketches[params.profile.feature_id]
    try:
        check_regions_apart(faces)
    except ProfileUnsupportedError as exc:
        return _profile_build_error(exc, params.profile.feature_id)
    ranks = [region_rank(face, plane, solved.entities) for face in faces]
    order = sorted(range(len(faces)), key=lambda i: (ranks[i][0], i))
    built = _region_tools(
        feature_id,
        params,
        state,
        [faces[i] for i in order],
        plane,
        reverse,
        region=True,
    )
    if isinstance(built, FeatureError):
        return built
    keys = [ranks[i][1] for i in order]
    return _add_regions(feature_id, state, *built, keys, merge=params.merge)


def _add_regions(
    feature_id: uuid.UUID,
    state: EvaluationState,
    tools: list[Solid],
    hooks: list[NameHook],
    keys: list[str | None],
    *,
    merge: bool,
) -> FeatureError | None:
    """Join, or make bodies of, several regions' solids in drawing order.

    The add half of a multi-region extrude or revolve
    (:func:`_evaluate_extrude_regions` states the rule). *keys* are the
    regions' :func:`region_rank` keys, for the body ids."""
    generated = [pair for hook in hooks for pair in hook]

    body_id = state.active_body_id
    if merge and body_id is not None:
        body = state.active_body
        assert body is not None
        volume = state.body_volume(body_id)
        for place, tool in enumerate(tools):
            try:
                fused = combine_body_measured(body, tool, "add", body_volume=volume)
            except DisjointAddError:
                return FeatureError(
                    code="join_off_body",
                    message=(
                        f"Region {place + 1} of {len(tools)} does not touch the "
                        "body, so Join would leave it floating. Move it onto the "
                        "body, or make the regions New Bodies."
                    ),
                )
            except BooleanError as exc:
                return FeatureError(code="boolean_failed", message=str(exc))
            body, volume = fused.shape, fused.volume
        state.set_active_body(body, generated, volume=volume)
        state.record_feature_tools(feature_id, "fuse", list(tools), generated)
        return None

    ids = [
        feature_id if place == 0 else region_body_id(feature_id, key, place)
        for place, key in enumerate(keys)
    ]
    saved = (
        dict(state.bodies),
        dict(state.topo_names),
        dict(state.body_volumes),
        state.active_body_id,
    )
    try:
        for body, tool, hook in zip(ids, tools, hooks, strict=True):
            state.start_body(body, tool, hook)
    except InvalidBodyError:
        state.bodies, state.topo_names, state.body_volumes = (
            saved[0],
            saved[1],
            saved[2],
        )
        state.active_body_id = saved[3]
        raise
    state.active_body_id = feature_id
    # Not recorded for a features-scope mirror: its record names ONE body, and
    # these tools landed in several (BACKLOG). The mirror reports it reflected
    # nothing rather than fusing them into one body.
    return None


def _extrude_tool(
    face: Face,
    plane: Plane,
    params: ExtrudeParamsV1,
    reverse: bool,
    history: OpHistory | None = None,
) -> Solid | FeatureError:
    """The solid one profile region sweeps to: a prism, or a twisted prism.

    THE single branch point between the straight and the twisted extrude, shared
    by the ADD and CUT paths so they can never disagree on it. No twist (the
    field absent, or ``0``) takes :func:`extrude_face` exactly as before, so an
    untwisted extrude is byte-identical to one built before the twist existed.
    A nonzero twist takes :func:`twisted_extrude_face`
    (docs/design/twisted-extrude.md); its refusal is ``twist_failed``. Both
    fill *history*, for the face names.
    """
    if not params.is_twisted:
        return extrude_face(face, plane, params.distance_mm, reverse, history=history)
    assert params.twist_angle_deg is not None  # is_twisted implies a value
    try:
        return twisted_extrude_face(
            face,
            plane,
            params.distance_mm,
            reverse,
            params.twist_angle_deg,
            params.twist_center or Point2D(x=0.0, y=0.0),
            history=history,
        )
    except TwistError as exc:
        return FeatureError(code="twist_failed", message=str(exc))


def _evaluate_extrude_cut(
    feature_id: uuid.UUID,
    params: ExtrudeParamsV1,
    state: EvaluationState,
    reverse: bool,
) -> FeatureError | None:
    """Subtract one OR MORE disjoint profile regions from the body (§4.3).

    The CUT branch of :func:`_evaluate_extrude`: N disjoint closed loops resolve
    to N independent removal regions (showcase F2 — a ring of lightening holes
    cut in one feature), each prism-extruded and cut from the running body in a
    deterministic order (:func:`build_profile_faces` sorts the regions). A
    single-region sketch resolves to exactly one tool, byte-identical to the
    former single-cut path (plate-with-holes cut unchanged). Cutting A then B is
    the same removal as cutting their union, and each step reuses
    :func:`combine_body`'s single-solid body-chain guarantee (design §7.6);
    the active body is only replaced once every region cuts cleanly, preserving
    last-good semantics on a mid-cut failure.

    On success the region prisms are RECORDED as this feature's removal tools
    (:meth:`EvaluationState.record_cut_tools`) so a later mirror / pattern
    replicates the exact solids that were cut — the same posture the Hole has had
    since FINDINGS #1, and what makes an intervening feature unable to shadow the
    removal (CM-1).
    """
    resolved = _resolve_profile_faces(params.profile, state)
    if isinstance(resolved, FeatureError):
        return resolved
    faces, plane = resolved
    if state.active_body is None:
        return FeatureError(
            code="no_prior_body",
            message=(
                "This extrude is set to Cut, but there is no body to cut. Add a "
                "body before it, or set it to add material."
            ),
        )

    built = _region_tools(
        feature_id, params, state, faces, plane, reverse, region=len(faces) > 1
    )
    if isinstance(built, FeatureError):
        return built
    ends: list[ToolEnds | None] = []
    if params.extent in ("through_all", "through_all_both"):
        into = plane.z_dir * (-1.0 if reverse else 1.0)
        both = params.extent == "through_all_both"
        ends = [
            ends_along(tool, into, mouth=False, ahead=True, behind=both)
            for tool in built[0]
        ]
    return _cut_regions(feature_id, state, *built, scope=params.cut_bodies, ends=ends)


def _cut_regions(
    feature_id: uuid.UUID,
    state: EvaluationState,
    tools: list[Solid],
    hooks: list[NameHook],
    *,
    scope: CutBodies | None,
    ends: Sequence[ToolEnds | None] = (),
) -> FeatureError | None:
    """Cut every region's solid, all or nothing (extrude and revolve)."""
    generated: list[tuple[Face, str | None]] = [pair for hook in hooks for pair in hook]
    if scope is not None:
        # Objects To Cut (CUT-OBJECTS-TO-CUT): every body met, or the listed
        # ones. A cut stored without the field takes the active-body loop below.
        return cut_scoped_bodies(
            state,
            tools,
            feature_id=feature_id,
            scope=scope,
            generated=generated,
            ends=ends,
        )
    body, body_id = state.active_body, state.active_body_id
    assert body is not None and body_id is not None
    volume = state.body_volume(body_id)
    try:
        for tool in tools:
            cut = combine_body_measured(body, tool, "cut", body_volume=volume)
            body, volume = cut.shape, cut.volume
    except CutRemovedNothingError as exc:
        state.missed_cut = ([body], tools)
        return FeatureError(code="cut_removed_nothing", message=str(exc))
    except BooleanError as exc:
        return FeatureError(code="boolean_failed", message=str(exc))
    state.set_active_body(body, generated, volume=volume)
    state.cut_bodies_met = [body_id]
    state.record_cut_tools(feature_id, tools, generated, ends)
    state.record_feature_tools(
        feature_id, "cut", list(tools), names=state.last_cut_names, ends=ends
    )
    return None


def _evaluate_revolve(
    item: EvaluatedFeatureInput, state: EvaluationState
) -> FeatureError | None:
    """Revolve an earlier sketch's profile about a sketch-plane axis (§4.3).

    The revolve sibling of :func:`_evaluate_extrude`: it shares the profile
    resolution + closed-wire check and the ``add``/``cut`` boolean, swapping
    the linear prism for a swept revolution. Several closed loops revolve as
    several regions, by the extrude's own rules (REVOLVE-MULTI-PROFILE: two
    grooves cut in one feature): :func:`_cut_regions`, :func:`_add_regions`.
    The axis is a LINE entity of the SAME sketch or a
    world ORIGIN axis (REVOLVE-1); :func:`resolve_revolve_axis` reduces either
    to one sketch-plane line, so everything after it is axis-kind-agnostic.
    Kernel failures surface as design error codes pinned to this feature —
    ``profile_not_closed``/``profile_unsupported`` (upstream sketch),
    ``no_axis`` (bad axis reference), ``axis_not_in_sketch_plane`` (a world axis
    that is not in the profile's plane, so the revolution would not sweep the
    profile's own cross-section), ``axis_intersects_profile`` (the axis crosses
    the profile → self-intersecting body), ``no_prior_body`` (cut with nothing
    to cut), ``revolve_failed``, ``boolean_failed``. the active body is
    only replaced on success (strict-prefix rule tessellates the last-good
    body, §4.3).
    """
    feature = item.feature
    assert isinstance(feature, RevolveFeature), "registry dispatches on type='revolve'"
    params = feature.params

    # Resolve the solved sketch, then the axis, THEN build the profile face:
    # the axis is resolved first so a construction centerline can close a
    # half-profile open only along the axis (build_revolve_profile_faces), the
    # natural SolidWorks/Fusion idiom. A profile already closed by real edges
    # (offset washer, real on-axis edge) builds byte-identically.
    resolved = _resolve_solved_profile(params.profile, state)
    if isinstance(resolved, FeatureError):
        return resolved
    plane, solved = resolved

    try:
        axis = resolve_revolve_axis(params.axis, plane, solved.entities)
    except NoAxisError as exc:
        return FeatureError(
            code="no_axis",
            message=str(exc),
            upstream_feature_id=params.profile.feature_id,
        )
    except AxisNotInSketchPlaneError as exc:
        return FeatureError(
            code="axis_not_in_sketch_plane",
            message=str(exc),
            upstream_feature_id=params.profile.feature_id,
        )

    try:
        faces, bounding = build_revolve_profile_faces(plane, solved.entities, axis)
    except (ProfileNotClosedError, ProfileUnsupportedError) as exc:
        return _profile_build_error(exc, params.profile.feature_id)

    try:
        check_axis_clears_profile(axis, solved.entities)
    except AxisIntersectsProfileError as exc:
        return FeatureError(
            code="axis_intersects_profile",
            message=str(exc),
            upstream_feature_id=params.profile.feature_id,
        )

    if params.operation == "cut" and state.active_body is None:
        return FeatureError(
            code="no_prior_body",
            message=(
                "This revolve is set to Cut, but there is no body to cut. Add a "
                "body before it, or set it to add material."
            ),
        )

    several = len(faces) > 1
    keys: list[str | None] = []
    if several:
        if params.operation == "add":
            try:
                check_regions_apart(faces)
            except ProfileUnsupportedError as exc:
                return _profile_build_error(exc, params.profile.feature_id)
        ranks = [region_rank(face, plane, bounding) for face in faces]
        order = sorted(range(len(faces)), key=lambda i: (ranks[i][0], i))
        faces, keys = [faces[i] for i in order], [ranks[i][1] for i in order]

    tools: list[Solid] = []
    hooks: list[NameHook] = []
    for face in faces:
        history = OpHistory()
        try:
            tool = revolve_face(
                face,
                axis,
                plane,
                params.angle_deg,
                params.direction == "reverse",
                history=history,
            )
        except RevolveError as exc:
            return FeatureError(code="revolve_failed", message=str(exc))
        tools.append(tool)
        hooks.append(
            swept_names(item.id, history, plane, solved.entities, region=several)
        )

    if several and params.operation == "cut":
        return _cut_regions(item.id, state, tools, hooks, scope=params.cut_bodies)
    if several:
        return _add_regions(item.id, state, tools, hooks, keys, merge=params.merge)
    (tool,), (generated,) = tools, hooks
    if params.operation == "cut":
        return cut_one_tool(
            state,
            tool,
            feature_id=item.id,
            scope=params.cut_bodies,
            generated=generated,
        )
    return _add_body(item, state, tool, merge=params.merge, generated=generated)


def _resolve_path_wire(
    path: FeatureRef, state: EvaluationState
) -> tuple[Wire, Plane] | FeatureError:
    """Resolve a sweep-path FeatureRef to its single path wire and its plane.

    The path sibling of :func:`_resolve_profile_face`: it re-checks the §2.2
    reference rule (documents enforces it at write time; geometry must not trust
    its callers), then assembles the path wire (open, or closed and G1) through
    :func:`geometry.kernel.build_path_wire` (construction geometry excluded
    there, the shared per-entity edge builder). Every failure flavour is a
    per-feature error pinned to the upstream path sketch.
    """
    path_id = path.feature_id
    solved = state.solved_sketches.get(path_id)
    plane = state.sketch_planes.get(path_id)
    if solved is None or plane is None:
        return FeatureError(
            code="reference_unresolved",
            message=(
                "The path sketch is missing, suppressed, failed, or later in the "
                "tree. Fix that sketch, or pick another path."
            ),
            upstream_feature_id=path_id,
        )
    try:
        return build_path_wire(plane, solved.entities), plane
    except PathEmptyError as exc:
        return FeatureError(
            code="sweep_path_empty", message=str(exc), upstream_feature_id=path_id
        )
    except PathNotConnectedError as exc:
        return FeatureError(
            code="sweep_path_not_connected",
            message=str(exc),
            upstream_feature_id=path_id,
        )
    except PathCornerError as exc:
        return FeatureError(
            code="sweep_path_not_tangent",
            message=str(exc),
            upstream_feature_id=path_id,
        )


def _evaluate_sweep(
    item: EvaluatedFeatureInput, state: EvaluationState
) -> FeatureError | None:
    """Sweep an earlier sketch's profile along an earlier sketch's path (§4.3).

    The first NON-PRISMATIC body-affecting handler: it shares extrude/revolve's
    profile resolution + closed-wire check (:func:`_resolve_profile_face`) and
    ``add``/``cut`` boolean (:func:`combine_body`), swapping the linear prism /
    revolution for a sweep along a SECOND sketch's path wire
    (:func:`_resolve_path_wire`). Kernel failures surface as design error codes
    pinned to the failing feature — ``profile_not_closed``/``profile_unsupported``
    and ``reference_unresolved`` (upstream profile), ``sweep_path_empty``/
    ``sweep_path_not_connected``/``sweep_path_not_tangent``/``reference_unresolved``
    (upstream path), ``no_prior_body`` (cut with nothing to cut),
    ``sweep_failed``, ``boolean_failed``. the active body is only replaced on
    success (strict-prefix rule tessellates the last-good body, §4.3).
    """
    feature = item.feature
    assert isinstance(feature, SweepFeature), "registry dispatches on type='sweep'"
    params = feature.params

    resolved = _resolve_profile_face(params.profile, state)
    if isinstance(resolved, FeatureError):
        return resolved
    face, plane, _ = resolved

    resolved_path = _resolve_path_wire(params.path, state)
    if isinstance(resolved_path, FeatureError):
        return resolved_path
    path, path_plane = resolved_path

    if params.operation == "cut" and state.active_body is None:
        return FeatureError(
            code="no_prior_body",
            message=(
                "This sweep is set to Cut, but there is no body to cut. Add a body "
                "before it, or set it to add material."
            ),
        )

    history = OpHistory()
    tool = _sweep_tool(face, plane, path, path_plane, params, history)
    if isinstance(tool, FeatureError):
        return tool
    generated = sweep_names(
        item.id,
        history,
        tool,
        face,
        (plane, state.solved_sketches[params.profile.feature_id].entities),
        path,
        (path_plane, state.solved_sketches[params.path.feature_id].entities),
    )

    if params.operation == "cut":
        return cut_one_tool(
            state,
            tool,
            feature_id=item.id,
            scope=params.cut_bodies,
            generated=generated,
        )
    return _add_body(item, state, tool, merge=params.merge, generated=generated)


def _sweep_tool(
    face: Face,
    plane: Plane,
    path: Wire,
    path_plane: Plane,
    params: SweepParamsV1,
    history: OpHistory,
) -> Solid | FeatureError:
    """The solid a sweep builds: a plain sweep, or one TWISTED along its path.

    THE single branch point for the sweep twist (TWIST-TO-SWEEP), shared by ADD
    and CUT. No twist (absent, or normalised away) takes :func:`sweep_profile`
    exactly as before, so every untwisted sweep is byte-identical to one built
    before the twist existed. A twist takes :func:`twisted_sweep_face`, which
    builds through the twisted extrude's own kernel call; a path it cannot twist
    exactly is ``twist_path_unsupported`` and a sweep it refuses is
    ``twist_failed`` (the extrude's code, the same kernel refusal).
    """
    if not params.is_twisted:
        try:
            return sweep_profile(face, path, path_plane, history)
        except SweepSelfIntersectingError as exc:
            return FeatureError(code="sweep_self_intersecting", message=str(exc))
        except SweepError as exc:
            return FeatureError(code="sweep_failed", message=str(exc))
    assert params.twist_angle_deg is not None  # is_twisted implies a value
    try:
        return twisted_sweep_face(face, plane, path, params.twist_angle_deg, history)
    except TwistPathError as exc:
        return FeatureError(code="twist_path_unsupported", message=str(exc))
    except TwistError as exc:
        return FeatureError(code="twist_failed", message=str(exc))


def _resolve_loft_section(
    ref: FeatureRef, state: EvaluationState
) -> Wire | Vertex | FeatureError:
    """Resolve one loft-section FeatureRef to its closed wire or apex vertex.

    A per-section sibling of :func:`_resolve_profile_face`: it re-checks the
    §2.2 reference rule (documents enforces it at write time; geometry must not
    trust its callers), then builds the section through the shared
    :func:`geometry.kernel.build_loft_section` (construction geometry excluded,
    single-closed-loop check, or a single apex point). Every failure flavour is
    a per-feature error pinned to the upstream section sketch.
    """
    section_id = ref.feature_id
    solved = state.solved_sketches.get(section_id)
    plane = state.sketch_planes.get(section_id)
    if solved is None or plane is None:
        return FeatureError(
            code="reference_unresolved",
            message=(
                "One of the loft's section sketches is missing, suppressed, "
                "failed, or later in the tree. Fix that sketch, or pick another "
                "section."
            ),
            upstream_feature_id=section_id,
        )
    try:
        return build_loft_section(plane, solved.entities)
    except ProfileNotClosedError as exc:
        return FeatureError(
            code="profile_not_closed", message=str(exc), upstream_feature_id=section_id
        )
    except ProfileUnsupportedError as exc:
        return FeatureError(
            code="profile_unsupported",
            message=str(exc),
            upstream_feature_id=section_id,
        )


def _evaluate_loft(
    item: EvaluatedFeatureInput, state: EvaluationState
) -> FeatureError | None:
    """Blend a solid through two or more ordered section sketches (§4.3).

    The loft sibling of :func:`_evaluate_sweep` and the second non-prismatic
    handler: it resolves each ordered section (:func:`_resolve_loft_section` —
    a closed wire or an apex point, sharing extrude/sweep's closed-wire check)
    and ruled-lofts them (:func:`loft_sections`), then applies the SAME
    ``add``/``cut`` boolean (:func:`combine_body`). Kernel failures surface as
    design error codes pinned to the failing feature — ``profile_not_closed``/
    ``profile_unsupported``/``reference_unresolved`` (upstream section),
    ``no_prior_body`` (cut with nothing to cut), ``loft_failed`` (incompatible
    sections / not one solid), ``boolean_failed``. the active body is only
    replaced on success (strict-prefix rule tessellates the last-good body,
    §4.3). Fewer than 2 sections cannot reach here — ``LoftParamsV1`` enforces
    ``min_length=2`` at request validation (a clean 422, never a 500).
    """
    feature = item.feature
    assert isinstance(feature, LoftFeature), "registry dispatches on type='loft'"
    params = feature.params

    sections: list[Wire | Vertex] = []
    first_wire: uuid.UUID | None = None
    for ref in params.profiles:
        resolved = _resolve_loft_section(ref, state)
        if isinstance(resolved, FeatureError):
            return resolved
        sections.append(resolved)
        if first_wire is None and isinstance(resolved, Wire):
            first_wire = ref.feature_id

    if params.operation == "cut" and state.active_body is None:
        return FeatureError(
            code="no_prior_body",
            message=(
                "This loft is set to Cut, but there is no body to cut. Add a body "
                "before it, or set it to add material."
            ),
        )

    history = OpHistory()
    try:
        tool = loft_sections(sections, history)
    except LoftError as exc:
        return FeatureError(code="loft_failed", message=str(exc))
    generated: NameHook = ()
    if first_wire is not None:
        generated = swept_names(
            item.id,
            history,
            state.sketch_planes[first_wire],
            state.solved_sketches[first_wire].entities,
            spans=len(sections) - 1,
        )

    if params.operation == "cut":
        return cut_one_tool(
            state,
            tool,
            feature_id=item.id,
            scope=params.cut_bodies,
            generated=generated,
        )
    return _add_body(item, state, tool, merge=params.merge, generated=generated)
