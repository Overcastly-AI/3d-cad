"""The Hole feature: a simple, counterbored or countersunk hole, optionally
tapped (a cosmetic thread callout), placed on a picked planar face and cut from
the body that owns that face (plus any bodies in its Feature Scope).
"""

# Underscore names are private to the geometry.features package rather than to
# one module, so importing them from a sibling module is intended.
# pyright: reportPrivateUsage=false

import uuid
from collections.abc import Sequence

from build123d import Compound, Face, Plane, Solid, Vector
from loft_wire.features import (
    EvaluatedFeatureInput,
    FeatureError,
    HoleBlindDepth,
    HoleCounterbore,
    HoleCountersink,
    HoleFeature,
    HoleParamsV1,
    HoleThroughAll,
    HoleToDepth,
)
from loft_wire.sketch_3d import Sketch3DVertexSnap

from geometry.features.bodies import _resolve_operand_body
from geometry.features.datum_sketch import (
    _resolve_face_datum_plane,
    _resolve_plane_side,
)
from geometry.features.naming_hooks import hole_names
from geometry.features.owner import edge_owner_body_id, face_owner_body_id
from geometry.features.state import (
    EvaluationState,
)
from geometry.features.vertex import resolve_vertex
from geometry.kernel import (
    BooleanError,
    HoleInvalidDiameterError,
    HoleOffBodyError,
    HoleRecessInvalidError,
    HoleTooDeepError,
    ThreadBoreMismatchError,
    ThreadUnsupportedError,
    bore_tool,
    check_tap_drill_bore,
    counterbore_tool,
    countersink_tool,
    label_hole_tool,
    resolve_iso_metric_thread,
)
from geometry.kernel.boolean_guard import MeasuredBody
from geometry.kernel.extrude_until import ExtentFaceUnreachableError
from geometry.kernel.hole import (
    bore_hole_measured,
    cut_counterbore_measured,
    cut_countersink_measured,
    cut_scoped_bore_measured,
    depth_to,
)
from geometry.kernel.naming import NameHook, OpHistory
from geometry.kernel.tool_ends import ToolEnds, ends_along
from geometry.kernel.types import BodyShape


def _check_hole_thread(params: HoleParamsV1) -> FeatureError | None:
    """Validate a hole's optional COSMETIC thread callout — typed, never silent.

    ``None`` when the hole is untapped or the callout is honourable; otherwise the
    per-feature error, mapped 1:1 from the kernel thread taxonomy
    (``geometry.kernel.threads``):

    * ``hole_thread_unsupported`` — the (nominal, pitch) pair is not an ISO 261
      combination the kernel knows;
    * ``hole_thread_mismatch`` — the authored bore is not a hole that thread can
      be tapped in (outside ``[minor diameter, nominal diameter)``).

    Pure param arithmetic, so it runs BEFORE the face resolves and before any
    boolean: a hole whose callout cannot be honoured must produce NO body at all,
    rather than a plain bore wearing a thread designation on the drawing (the
    silent-wrong class this slice exists to close).
    """
    thread = params.thread
    if thread is None:
        return None
    try:
        resolved = resolve_iso_metric_thread(
            thread.nominal_diameter_mm, thread.pitch_mm
        )
        check_tap_drill_bore(resolved, params.diameter_mm)
    except ThreadUnsupportedError as exc:
        return FeatureError(code="hole_thread_unsupported", message=str(exc))
    except ThreadBoreMismatchError as exc:
        return FeatureError(code="hole_thread_mismatch", message=str(exc))
    return None


def _to_target(
    depth: HoleToDepth, state: EvaluationState
) -> Plane | Vector | FeatureError:
    """Where a hole drilled "To" ends: the plane an extrude's To Face would take
    (the same resolver and errors), or a model vertex."""
    target = depth.target
    if not isinstance(target, Sketch3DVertexSnap):
        return _resolve_plane_side(target, state, role="The hole's end")
    owner = edge_owner_body_id(target.edge, state)
    if isinstance(owner, FeatureError):
        return owner
    assert owner is not None, "a hole has a body before it"
    return resolve_vertex(
        target, state, owner, lost="This hole lost the vertex it is drilled to."
    )


def _depths(
    params: HoleParamsV1,
    plane: Plane,
    points: list[tuple[float, float, float]],
    state: EvaluationState,
) -> Sequence[float | None] | FeatureError:
    """How deep the full diameter goes at each point; ``None`` is through all."""
    if isinstance(params.depth, HoleBlindDepth):
        return [params.depth.depth_mm] * len(points)
    if isinstance(params.depth, HoleThroughAll):
        return [None] * len(points)
    target = _to_target(params.depth, state)
    if isinstance(target, FeatureError):
        return target
    try:
        return [depth_to(plane, point, target) for point in points]
    except ExtentFaceUnreachableError as exc:
        return FeatureError(code="extent_face_unreachable", message=str(exc))


def _evaluate_hole(
    item: EvaluatedFeatureInput, state: EvaluationState
) -> FeatureError | None:
    """Drill a cylindrical hole into the body owning a face, at a point on it (§4.3).

    The dedicated Hole feature (BACKLOG P2, slice 1 — the simple bore; slice 2 —
    the optional coaxial counterbore / countersink recess, and the optional
    COSMETIC thread callout that makes the hole TAPPED). It needs a prior
    body-affecting feature (``no_prior_body`` otherwise). It drills the body that
    OWNS the picked face (:func:`face_owner_body_id`, HOLE-ACTIVE-BODY — the
    Fusion 360 / SolidWorks rule), which then becomes the active body; a
    through-all hole's ``scope_bodies`` (SolidWorks' Feature Scope) are bored
    too (:func:`_cut_scope`). The placement FACE is
    resolved by the SAME stage-1 planar-face signature the ``on_face`` datum /
    shell openings use (:func:`resolve_face_plane`, via
    :func:`_resolve_face_datum_plane` — offset 0): a ref that no longer resolves
    is ``subshape_unresolved``, a congruent twin ``subshape_ambiguous``, a
    non-planar / missing face likewise (planar faces only carry a signature). The
    drill cuts INTO the material (opposite the face's outward normal — the correct
    direction, automatically) through the shared cut boolean; a counterbore /
    countersink then sinks a larger coaxial recess at the face. Failures degrade to
    typed per-feature errors, never a 500 or a silently wrong body:
    ``hole_off_body`` (the point is off the face / the direction is wrong — no
    material removed), ``hole_too_deep`` (a blind depth OR a recess depth exceeds
    the available material / overhangs the face edge), ``extent_face_unreachable``
    (a "To" hole that never reaches its target), ``hole_cbore_invalid`` /
    ``hole_csink_invalid`` (a recess no wider than the bore),
    ``hole_thread_unsupported`` / ``hole_thread_mismatch`` (a thread callout the
    kernel cannot honour), or ``boolean_failed`` (a kernel cut failure /
    lump-count change). The active body is only replaced on success (strict-prefix
    rule tessellates the last-good body, §4.3).

    A ``thread`` callout is COSMETIC (``geometry.kernel.threads``): it adds no
    geometry — the drilled solid is byte-identical to the same hole untapped — so
    a tapped hole mirrors/patterns/shells exactly as its bore does. It is
    validated FIRST, before any geometry runs, because it is pure param
    arithmetic: an unhonourable designation therefore never produces a body, and
    never silently degrades to a plain hole carrying a thread callout nobody can
    cut.
    """
    feature = item.feature
    assert isinstance(feature, HoleFeature), "registry dispatches on type='hole'"
    params = feature.params

    if state.active_body is None or state.active_body_id is None:
        return FeatureError(
            code="no_prior_body",
            message=(
                "A hole needs a body to drill. Add a feature that makes one before "
                "this hole."
            ),
        )

    thread_error = _check_hole_thread(params)
    if thread_error is not None:
        return thread_error

    # HOLE-ACTIVE-BODY: drill the body that OWNS the picked face, not the
    # most recently built one (they differ in any multi-body part).
    owner_id = face_owner_body_id(params.face, state)
    if isinstance(owner_id, FeatureError):
        return owner_id
    assert owner_id is not None, "a part with an active body has an owner"
    active = state.bodies[owner_id]
    active_id = owner_id
    plane = _resolve_face_datum_plane(params.face, 0.0, state, body_id=owner_id)
    if isinstance(plane, FeatureError):
        return plane
    blind = not isinstance(params.depth, HoleThroughAll)
    # A blind hole KEEPS its Feature Scope (a switch back to through-all
    # restores it) but cuts only its owner: its depth is measured there.
    scoped: list[tuple[uuid.UUID, BodyShape]] = []
    for index, ref in enumerate([] if blind else params.scope_bodies or []):
        if ref.feature_id == owner_id:
            continue
        body = _resolve_operand_body(
            ref, state, slot=f"Body {index + 1} of the hole's Feature Scope"
        )
        if isinstance(body, FeatureError):
            return body
        scoped.append((ref.feature_id, body))

    tip = (
        None if isinstance(params.depth, HoleThroughAll) else params.depth.tip_angle_deg
    )
    hole_type = params.type
    # Every drill point (``position``, then ``extra_positions``: SolidWorks
    # Hole Wizard positions), cut one after another into the owner. Point *i*
    # names its faces ``hole:<i>:<role>`` (DESIGN-INTENT-REFS), so a resize
    # keeps every name and a moved point keeps its own.
    points = [(p.x, p.y, p.z) for p in params.positions()]
    depths = _depths(params, plane, points, state)
    if isinstance(depths, FeatureError):
        return depths
    drilled: MeasuredBody | None = None
    shape: BodyShape = active
    volume = state.body_volume(active_id)
    names: list[tuple[Face, str | None]] = []
    try:
        for instance, point in enumerate(points):
            history = OpHistory()
            drilled = bore_hole_measured(
                shape,
                plane,
                point,
                params.diameter_mm,
                through_all=not blind,
                depth_mm=depths[instance],
                tip_angle_deg=tip,
                must_fit=not isinstance(params.depth, HoleToDepth),
                body_volume=volume,
                history=history,
            )
            # Slice 2: sink the optional coaxial recess (counterbore /
            # countersink) at the face, cut ALONGSIDE the bore.
            if isinstance(hole_type, HoleCounterbore):
                drilled = cut_counterbore_measured(
                    drilled.shape,
                    plane,
                    point,
                    bore_diameter_mm=params.diameter_mm,
                    cbore_diameter_mm=hole_type.cbore_diameter_mm,
                    cbore_depth_mm=hole_type.cbore_depth_mm,
                    history=history,
                    body_volume=drilled.volume,
                )
            elif isinstance(hole_type, HoleCountersink):
                drilled = cut_countersink_measured(
                    drilled.shape,
                    plane,
                    point,
                    bore_diameter_mm=params.diameter_mm,
                    csink_diameter_mm=hole_type.csink_diameter_mm,
                    csink_angle_deg=hole_type.csink_angle_deg,
                    history=history,
                    body_volume=drilled.volume,
                )
            names.extend(hole_names(item.id, history, instance))
            shape = drilled.shape
            volume = drilled.volume
    except HoleInvalidDiameterError as exc:
        # Unreachable from the API (HoleParamsV1.diameter_mm is Field(gt=0)); the
        # typed guard keeps a script/pattern path from surfacing a raw OCCT raise
        # as a 500 (FINDINGS #23).
        return FeatureError(code="hole_invalid_diameter", message=str(exc))
    except HoleRecessInvalidError as exc:
        code = (
            "hole_cbore_invalid"
            if isinstance(params.type, HoleCounterbore)
            else "hole_csink_invalid"
        )
        return FeatureError(code=code, message=str(exc))
    except HoleOffBodyError as exc:
        return FeatureError(code="hole_off_body", message=str(exc))
    except HoleTooDeepError as exc:
        return FeatureError(code="hole_too_deep", message=str(exc))
    except BooleanError as exc:
        return FeatureError(code="boolean_failed", message=str(exc))
    assert drilled is not None, "a hole has at least one point"
    scoped_cuts = _cut_scope(item, state, active, plane, points, scoped)
    if isinstance(scoped_cuts, FeatureError):
        return scoped_cuts
    state.set_body(owner_id, drilled.shape, names, volume=drilled.volume)
    for body_id, (cut, scope_names) in scoped_cuts.items():
        state.set_body(body_id, cut.shape, scope_names, volume=cut.volume)
    # The drilled body becomes the active one — the body the last feature
    # touched, as a boolean's result or a new body does — so a following
    # pattern / mirror of this hole repeats it in the body it was drilled in.
    state.active_body_id = owner_id
    # Capture the removal tool(s) for a following pattern / mirror of this hole
    # (FINDINGS #1). Rebuilt from the SAME pre-cut ``active`` body the cuts used, so
    # every tool is byte-identical to what was removed; the recess builders reuse the
    # already-validated params. Pure geometry — the cut already succeeded above.
    tools: list[Solid] = []
    tool_names: list[tuple[Face, str | None]] = []
    ends: list[ToolEnds | None] = []
    into = -plane.z_dir
    for instance, point in enumerate(points):
        bore = bore_tool(
            active,
            plane,
            point,
            params.diameter_mm,
            through_all=not blind,
            depth_mm=depths[instance],
            tip_angle_deg=tip,
        )
        # The recorded tools are labelled the same way, so a features-scope
        # pattern or mirror of this hole names each copy's faces after these.
        labelled = OpHistory()
        label_hole_tool(labelled, bore, plane, "wall", "floor" if blind else None)
        tools.append(bore)
        ends.append(ends_along(bore, into, mouth=True, ahead=not blind))
        if isinstance(hole_type, HoleCounterbore):
            recess = counterbore_tool(
                active,
                plane,
                point,
                bore_diameter_mm=params.diameter_mm,
                cbore_diameter_mm=hole_type.cbore_diameter_mm,
                cbore_depth_mm=hole_type.cbore_depth_mm,
            )
            label_hole_tool(labelled, recess, plane, "cbore_wall", "cbore_floor")
            tools.append(recess)
        elif isinstance(hole_type, HoleCountersink):
            recess = countersink_tool(
                active,
                plane,
                point,
                bore_diameter_mm=params.diameter_mm,
                csink_diameter_mm=hole_type.csink_diameter_mm,
                csink_angle_deg=hole_type.csink_angle_deg,
            )
            label_hole_tool(labelled, recess, plane, "csink_cone", None)
            tools.append(recess)
        if len(tools) > len(ends):
            ends.append(ends_along(tools[-1], into, mouth=True, ahead=False))
        tool_names.extend(hole_names(item.id, labelled, instance))
    state.record_cut_tools(item.id, tools, tool_names, ends)
    state.record_feature_tools(
        item.id, "cut", list(tools), names=state.last_cut_names, ends=ends
    )
    return None


def _cut_scope(
    item: EvaluatedFeatureInput,
    state: EvaluationState,
    owner: BodyShape,
    plane: Plane,
    points: list[tuple[float, float, float]],
    scoped: list[tuple[uuid.UUID, BodyShape]],
) -> dict[uuid.UUID, tuple[MeasuredBody, NameHook]] | FeatureError:
    """Cut the through-all bore from each FURTHER body of the hole's Feature
    Scope (SolidWorks' Feature Scope; HOLE-ACTIVE-BODY).

    ONE coaxial tool serves every scoped body: :func:`bore_tool` over the union
    of the owner and the scoped bodies, so its span clears all of them. Only
    the bore is cut here — a counterbore / countersink seats in the owner,
    where its depth was validated. Pure: the state is written by the caller on
    success, so a body the bore misses (``hole_off_body``, pinned to that
    body's base feature) leaves every body untouched.
    """
    feature = item.feature
    assert isinstance(feature, HoleFeature)
    if not scoped:
        return {}
    reach = Compound(children=[owner, *(body for _, body in scoped)])
    # One coaxial tool per drill point, each labelled as its own instance.
    tools: list[Solid] = []
    names: list[tuple[Face, str | None]] = []
    for instance, point in enumerate(points):
        tool = bore_tool(
            reach,
            plane,
            point,
            feature.params.diameter_mm,
            through_all=True,
            depth_mm=None,
        )
        labelled = OpHistory()
        label_hole_tool(labelled, tool, plane, "wall", None)
        names.extend(hole_names(item.id, labelled, instance))
        tools.append(tool)
    cuts: dict[uuid.UUID, tuple[MeasuredBody, NameHook]] = {}
    for body_id, body in scoped:
        try:
            cut: MeasuredBody | None = None
            shape: BodyShape = body
            volume = state.body_volume(body_id)
            for tool in tools:
                cut = cut_scoped_bore_measured(shape, tool, body_volume=volume)
                shape, volume = cut.shape, cut.volume
        except HoleOffBodyError as exc:
            return FeatureError(
                code="hole_off_body", message=str(exc), upstream_feature_id=body_id
            )
        except BooleanError as exc:
            return FeatureError(code="boolean_failed", message=str(exc))
        assert cut is not None, "a hole has at least one point"
        cuts[body_id] = (cut, names)
    return cuts
