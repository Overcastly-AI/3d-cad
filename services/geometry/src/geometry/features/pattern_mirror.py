"""Pattern (linear and circular) and mirror, in their ``body`` and ``features``
scopes.

Both replicate material already in the tree. The ``body`` scope works from the
active body plus the recorded cut tools, read under two different documented
rules (:func:`_pattern_cut_tools`, :func:`_mirror_cut_tools`); the ``features``
scope replays the per-feature tool records (docs/design/mirror-semantics.md,
docs/design/pattern-scope.md).
"""

import uuid
from collections.abc import Sequence
from dataclasses import replace

from build123d import Face, Plane, Solid, Vector
from loft_wire.features import (
    AxisOriginRef,
    CircularPatternParamsV1,
    CylinderFaceAxisRef,
    EdgeSubshapeRef,
    EvaluatedFeatureInput,
    FeatureError,
    FeatureRef,
    LinearPatternParamsV1,
    MirrorFeature,
    MirrorFeaturesScope,
    PatternFeature,
    PatternFeaturesScope,
    PatternGeometry,
)
from loft_wire.geometry import Vec3

from geometry.features.datum_sketch import (
    resolve_sketch_plane,
)
from geometry.features.naming_hooks import (
    body_copy_names,
    body_descriptions,
    body_scope_descriptions,
    described_copies,
    placed_names,
)
from geometry.features.nouns import a_feature
from geometry.features.owner import edge_owner_body_id
from geometry.features.state import (
    EvaluationState,
    RecordedToolGroup,
)
from geometry.kernel import (
    MirrorError,
    MirrorUnreachableError,
    PatternAngleError,
    PatternAxisError,
    PatternCountError,
    PatternDirectionError,
    PatternDisjointError,
    PatternError,
    PatternSpacingError,
    PatternUnreachableError,
    check_pattern_count,
    cut_placed_tools,
    cut_reflected_tools,
    fuse_placed_tools,
    fuse_reflected_tools,
    mirror_cut,
    mirror_union,
    reflect_tools,
    removal_reaches_body,
)
from geometry.kernel.boolean_guard import ChainVolume
from geometry.kernel.cylinder_axis import resolve_cylinder_axis
from geometry.kernel.edges import resolve_edge_durable
from geometry.kernel.faces import SubshapeAmbiguousError, SubshapeUnresolvedError
from geometry.kernel.naming import NameHook, copied_names
from geometry.kernel.pattern import (
    MIN_DIRECTION_MAGNITUDE,
    LinearDirection,
    PatternParallelError,
    Placement,
    canonical_axis_sense,
    circular_placement,
    edge_axis,
    instance_label,
    linear_placement,
    pattern_cut,
    pattern_union,
)
from geometry.kernel.tool_ends import fit_copies, fitted
from geometry.kernel.types import BodyShape


def _names(hook: NameHook) -> list[str | None] | None:
    """A copy's face names in its own face order (its hook's order), or ``None``."""
    return [name for _face, name in hook] if hook else None


def _active_chain(state: EvaluationState) -> ChainVolume:
    """The active body's memoised volume, to thread through a mirror or pattern.

    Its booleans read it instead of integrating the body again and leave the
    result's volume in it, which the feature records when it installs the
    result (PERF-REBUILD-200 pass 2, RESEARCH §15a step 5).
    """
    body_id = state.active_body_id
    return ChainVolume(None if body_id is None else state.body_volumes.get(body_id))


def _recorded_cut_tools(state: EvaluationState) -> list[Solid] | None:
    """:attr:`~EvaluationState.last_cut_tools`, but only while they still APPLY.

    The shared read both replication rules below start from: the recorded tools are
    offered only when the body they were cut from is still the active body (§MB-0),
    so a pocket in body A can never be reflected/arrayed into body B. ``None``
    otherwise — the caller replicates whole-body copies.
    """
    if state.last_cut_tools is None or state.last_cut_body_id != state.active_body_id:
        return None
    return state.last_cut_tools


def _pattern_cut_tools(state: EvaluationState) -> list[Solid] | None:
    """The tools a PATTERN should array, or ``None`` for whole-body copies.

    The pattern's source inference (BACKLOG #3, option a — reviewed and LOCKED):
    the source is the IMMEDIATELY-preceding body-affecting feature, so a pattern
    arrays a removal only when that feature is the cut which recorded the tools.
    Any other predecessor — an add (a boss), a fillet, an intervening modifier —
    means "array the body-so-far", which is a legitimate and useful reading and is
    guarded by ``test_add_pattern_after_a_cut_hole_still_unions_whole_body`` and
    ``test_pattern_after_an_intervening_fillet_unions_whole_body_not_recut``.

    Deliberately NOT the mirror's rule (:func:`_mirror_cut_tools`): the two verbs
    ask different questions of the same recorded tools. Shadowing costs a pattern
    only a less useful reading; it cost the mirror EXISTING GEOMETRY (CM-1).
    """
    if state.last_cut_feature_id != state.prev_body_feature_id:
        return None
    return _recorded_cut_tools(state)


def _mirror_cut_tools(state: EvaluationState) -> list[Solid] | None:
    """The tools a MIRROR should reflect, or ``None`` for reflect-and-union.

    The MOST RECENT cut of this body, however many non-cut features sit between it
    and the mirror (CM-1 fix, 2026-07-25). The mirror cannot use the pattern's
    immediate-predecessor rule, because the fallback is not merely less useful — it
    is DESTRUCTIVE: ``mirror_union`` reflects the whole body and fuses it, so the
    reflection's material FILLS the existing void, and a hole drilled before an
    unrelated chamfer/fillet/boss silently disappeared (the FINDINGS #2
    featureless-brick symptom, measured 31640.0 mm^3 vs 29629.3807 correct, with no
    cylindrical face left in the topology).

    Reflecting the most recent cut is the consistent generalisation of the LOCKED
    v1 semantic "a mirror reflects that removal" (``mirror_cut``): the cut path
    never unions material, so EVERY earlier void survives untouched — which is what
    keeps ``test_mirror_preserves_a_cut_that_precedes_the_mirrored_one`` (29600.0,
    pocket A preserved) green, and why the tempting "union then re-subtract both
    tool sets" alternative is still rejected (it welds pocket A shut at 30400.0).
    What v1 does NOT do is reflect an intervening ADD's material: a boss added
    after the cut is not duplicated (documented limit, GEOMETRY-QA 2026-07-25 —
    mirroring a SELECTED SET of features is the incumbent semantic and a v2 item).
    """
    return _recorded_cut_tools(state)


#: A resolved circular axis: a point on it and its direction (world mm).
_Axis = tuple[tuple[float, float, float], tuple[float, float, float]]


def _vec(v: Vec3) -> tuple[float, float, float]:
    return (v.x, v.y, v.z)


def _linear_direction(
    direction: Vec3,
    spacing_mm: float,
    count: int,
    extent: bool,
    flip: bool,
    symmetric: bool,
) -> LinearDirection:
    return LinearDirection(_vec(direction), spacing_mm, count, extent, flip, symmetric)


def _placement(geometry: PatternGeometry, axis: _Axis | None = None) -> Placement:
    """The kernel :class:`Placement` of a pattern's params (PATTERN-GRID).

    *axis* is the resolved picked axis of a circular pattern
    (:func:`_resolve_axis`); without one the typed ``axis_point`` /
    ``axis_direction`` are the axis. Raises the kernel's ``Pattern*Error``s, which
    :func:`_evaluate_pattern` maps to ``pattern_*`` codes.
    """
    if isinstance(geometry, LinearPatternParamsV1):
        first = _linear_direction(
            geometry.direction,
            geometry.spacing_mm,
            geometry.count,
            geometry.distance_type == "extent",
            geometry.flip,
            geometry.symmetric,
        )
        second = geometry.direction_2
        return linear_placement(
            first,
            None
            if second is None
            else _linear_direction(
                second.direction,
                second.spacing_mm,
                second.count,
                second.distance_type == "extent",
                second.flip,
                second.symmetric,
            ),
            frozenset((s.i, s.j) for s in geometry.skip),
        )
    assert isinstance(geometry, CircularPatternParamsV1)  # closed union
    point, direction = (
        axis
        if axis is not None
        else (_vec(geometry.axis_point), _vec(geometry.axis_direction))
    )
    if geometry.flip:
        direction = (-direction[0], -direction[1], -direction[2])
    return circular_placement(
        point,
        direction,
        geometry.angle_deg,
        geometry.count,
        frozenset(s.i for s in geometry.skip),
    )


def _total_count(geometry: PatternGeometry) -> int:
    """Every instance the params ask for, seed and skipped ones included."""
    if isinstance(geometry, CircularPatternParamsV1):
        return geometry.count
    total = 2 * geometry.count - 1 if geometry.symmetric else geometry.count
    second = geometry.direction_2
    if second is not None:
        total *= 2 * second.count - 1 if second.symmetric else second.count
    return total


#: World direction of each origin axis.
_ORIGIN_AXES: dict[str, Vector] = {
    "X": Vector(1.0, 0.0, 0.0),
    "Y": Vector(0.0, 1.0, 0.0),
    "Z": Vector(0.0, 0.0, 1.0),
}


def _axis_error(code: str, message: str, upstream: uuid.UUID | None) -> FeatureError:
    return FeatureError(code=code, message=message, upstream_feature_id=upstream)


def _picked_axis_line(
    ref: AxisOriginRef | EdgeSubshapeRef | CylinderFaceAxisRef,
    state: EvaluationState,
) -> tuple[Vector, Vector] | FeatureError:
    """The LINE a picked axis names, resolved against this rebuild's bodies."""
    if isinstance(ref, AxisOriginRef):
        return Vector(0.0, 0.0, 0.0), _ORIGIN_AXES[ref.axis]
    if isinstance(ref, EdgeSubshapeRef):
        owner = edge_owner_body_id(ref, state)
        if isinstance(owner, FeatureError):
            return owner
        if owner is None:
            return _axis_error(
                "subshape_unresolved",
                "The pattern's axis is a model edge, but there is no body before "
                "the pattern. Move the pattern after the feature that makes the "
                "body.",
                ref.feature_id,
            )
        try:
            resolved = resolve_edge_durable(
                state.bodies[owner],
                ref.selector.signature,
                tally=state.subshape_tally,
                face_names=state.body_face_names(owner),
            )
        except SubshapeUnresolvedError as exc:
            return _axis_error("subshape_unresolved", str(exc), ref.feature_id)
        except SubshapeAmbiguousError as exc:
            return _axis_error("subshape_ambiguous", str(exc), ref.feature_id)
        line = edge_axis(resolved.edge)
        if line is None:
            return _axis_error(
                "pattern_bad_axis",
                "The pattern's axis edge is neither straight nor circular, so it "
                "gives no axis. Pick a straight edge, a circular edge or a "
                "cylindrical face.",
                ref.feature_id,
            )
        return line
    body = state.active_body
    if body is None:
        return _axis_error(
            "subshape_unresolved",
            "The pattern's axis is a cylindrical face, but there is no body before "
            "the pattern. Move the pattern after the feature that makes the body.",
            ref.anchor.feature_id,
        )
    try:
        return resolve_cylinder_axis(body, ref.signature)
    except SubshapeUnresolvedError as exc:
        return _axis_error("subshape_unresolved", str(exc), ref.anchor.feature_id)


def _resolve_axis(
    geometry: PatternGeometry, state: EvaluationState
) -> _Axis | FeatureError | None:
    """A circular pattern's picked axis as ``(point, direction)``, or ``None``
    when it has none (the typed ``axis_point`` / ``axis_direction`` are the axis).

    The pick gives the LINE; its SENSE (which way the ring turns) follows the
    stored ``axis_direction``, which the dialog writes from the pick, so a
    circle or cylinder whose kernel orientation flips on rebuild cannot reverse
    a partial ring. With no usable stored direction the sense is canonical
    (:func:`~geometry.kernel.pattern.canonical_axis_sense`).
    """
    if not isinstance(geometry, CircularPatternParamsV1) or geometry.axis_ref is None:
        return None
    line = _picked_axis_line(geometry.axis_ref, state)
    if isinstance(line, FeatureError):
        return line
    point, direction = line
    if direction.length <= MIN_DIRECTION_MAGNITUDE:
        return _axis_error(
            "pattern_bad_axis",
            "The picked axis has no length. Pick a longer edge, or another axis.",
            None,
        )
    direction = direction.normalized()
    stored = Vector(*_vec(geometry.axis_direction))
    if (
        stored.length > MIN_DIRECTION_MAGNITUDE
        and abs(direction.dot(stored.normalized())) > MIN_DIRECTION_MAGNITUDE
    ):
        if direction.dot(stored) < 0:
            direction = -direction
    else:
        direction = canonical_axis_sense(direction)
    return (point.X, point.Y, point.Z), (direction.X, direction.Y, direction.Z)


def _apply_pattern(
    body: BodyShape,
    geometry: PatternGeometry,
    tools: list[Solid] | None,
    copies: list[BodyShape] | None = None,
    chain: ChainVolume | None = None,
    placement: Placement | None = None,
    placed_tools: list[BodyShape] | None = None,
) -> BodyShape:
    """Dispatch one ``body``-scope pattern to its kernel op (union or cut).

    ``tools is None`` selects the ADD (union whole-body copies) path; a tool list
    selects the CUT path with its vacuous-cut fallback (BACKLOG #3). *placement*
    defaults to the params' own (no picked axis). A count of 1 is checked before
    anything else is validated, so a one-instance pattern stays the no-op it
    always was.
    """
    check_pattern_count(geometry.count)
    if _total_count(geometry) == 1:
        return body
    where = placement if placement is not None else _placement(geometry)
    if tools is not None:
        return pattern_cut(
            body, tools, where, copies=copies, placed_tools=placed_tools, chain=chain
        )
    return pattern_union(body, where, copies=copies, chain=chain)


def _pattern_placements(
    sources: list[BodyShape],
    geometry: PatternGeometry,
    placement: Placement | None = None,
) -> list[BodyShape]:
    """The placed copies of *sources* — through the SAME :class:`Placement` the
    ops use (CLAUDE.md DRY), so a recorded contribution can never drift from
    what the pattern applied."""
    where = placement if placement is not None else _placement(geometry)
    return where.apply(sources)


def _pattern_contribution(
    body: BodyShape,
    geometry: PatternGeometry,
    tools: list[Solid] | None,
    placement: Placement | None = None,
) -> RecordedToolGroup:
    """What a SUCCEEDED pattern contributed, as one reflectable group (§4.5).

    A pattern's contribution is its ``count - 1`` PLACED rigid instances — placed
    tool copies (cut) or placed whole-body copies (add). Recording and reflecting
    those PLACEMENTS, rather than the pattern's parameters, is what makes a
    reflected CIRCULAR pattern correct: a reflection reverses handedness, so a
    re-derived ring with the same positive ``angle_deg`` about the reflected axis
    would wind backwards (mirror-semantics §4.5). ``count == 1`` yields an empty
    group — a no-op pattern contributed nothing to reflect.

    Mirrors :func:`_apply_pattern`'s branch structure including its vacuous-cut
    FALLBACK: when no placed tool copy can reach the body the kernel replicated the
    WHOLE body instead, so the contribution is those body copies under ``fuse``.
    Called only after the pattern succeeded, so the shared validation inside the
    placement helpers cannot raise here. Locked against drift by
    ``test_recorded_pattern_contribution_reproduces_the_pattern``.
    """
    if _total_count(geometry) == 1:
        # Empty, but under the boolean the seed is read from: with a predecessor
        # cut the no-op pattern "repeats" that cut, and `_body_pattern_seed`
        # keys the seed off this op. A `fuse` here once made a count-1 pattern
        # of a hole seed the WHOLE body (review, PATTERN-GRID).
        return RecordedToolGroup("cut" if tools else "fuse", [])
    if tools is not None:
        cut_copies = _pattern_placements(list(tools), geometry, placement)
        if cut_copies and removal_reaches_body(body, cut_copies):
            return RecordedToolGroup("cut", cut_copies)
    return RecordedToolGroup("fuse", _pattern_placements([body], geometry, placement))


def _describe_pattern(
    pattern_id: uuid.UUID,
    state: EvaluationState,
    seed: RecordedToolGroup,
    contribution: RecordedToolGroup,
    labels: Sequence[str],
) -> list[RecordedToolGroup]:
    """A ``body``-scope pattern's two groups, saying what their faces are copies of,
    for the feature that repeats this pattern to describe its own copies by."""
    known = (
        list(state.last_cut_names)
        if seed.op == "cut"
        else [body_descriptions(state, body) for body in seed.tools]
    )
    seed = replace(seed, described=known)
    placed = described_copies(pattern_id, seed, contribution.tools, labels)
    return [seed, replace(contribution, described=[_names(h) for h in placed])]


def _body_pattern_seed(
    state: EvaluationState,
    body: BodyShape,
    contribution: RecordedToolGroup,
    tools: list[Solid] | None,
    pattern_id: uuid.UUID,
) -> RecordedToolGroup:
    """The seed a ``body``-scope pattern repeated, as a group (RESEARCH, PATTERN-GRID).

    The cut path's seed is the predecessor cut's tools, stamped with THAT feature's
    origin so a selection naming both it and this pattern applies it once. The add
    path (and the vacuous-cut fallback, which is the add path) repeated the whole
    pre-pattern body, so the body is the seed.
    """
    cut_feature = state.last_cut_feature_id
    if contribution.op == "cut" and tools is not None and cut_feature is not None:
        source = state.feature_tools.get(cut_feature)
        names = source.groups[0].names if source and source.groups else []
        return RecordedToolGroup(
            "cut", list(tools), names, origin=(cut_feature, 0), ends=state.last_cut_ends
        )
    return RecordedToolGroup("fuse", [body], origin=(pattern_id, -1))


def _evaluate_pattern_features(
    scope: PatternFeaturesScope,
    state: EvaluationState,
    active: BodyShape,
    geometry: PatternGeometry,
    pattern_id: uuid.UUID,
    axis: _Axis | None,
) -> FeatureError | list[RecordedToolGroup]:
    """Repeat the RECORDED TOOLS of an explicit feature selection (v2, §3).

    The v2 mechanism, and deliberately the mirror's mechanism with ``place``
    substituted for ``reflect`` (docs/design/pattern-scope.md §3, the sibling of
    mirror-semantics §4): for each selected feature in TREE order (§6), take the
    rigid tool solid(s) it recorded at its OWN evaluation, place a copy of each at
    this pattern's ``k = 1 .. count-1`` placements, and re-apply THAT feature's own
    boolean — ``fuse`` for an additive contributor, ``cut`` for a subtractive one.
    Parameters are never re-derived, and the placements come from the SAME kernel
    helpers the ``body`` path calls, so what a selection repeats can never drift
    from what a pattern applies.

    This is where §1's coin flip dies. Neither inference of the v1 pattern runs on
    this path: the seed is not read off ``prev_body_feature_id`` (so an unrelated
    fillet between the hole and the pattern changes NOTHING — flip A), and there is
    no vacuous-cut fallback (so a removal that lands off the part is
    ``pattern_feature_unreachable``, not a silently doubled body — flip B).

    Typed per-feature refusals (§4), each pinned to the offending SELECTED feature
    via ``upstream_feature_id`` so the UI can name the true cause:

    * ``reference_unresolved`` — the id is not a feature of this evaluated prefix
      (documents 422s a forward/self/missing ref at write time; this is the backstop);
    * ``pattern_feature_unsupported`` — the named kind has no repeatable
      contribution: a MODIFIER, a ``sketch``/``datum``, a ``boolean``, or a
      ``body``-scope mirror/pattern (§3);
    * ``pattern_feature_other_body`` — the tools were recorded against a different
      body than the active one (§MB-0);
    * ``pattern_feature_unreachable`` — a placed cut removes nothing (§4);
    * ``pattern_feature_not_evaluated`` — nothing was recorded for any selected
      feature, so the pattern would be a silent no-op.

    ``count == 1`` is a documented no-op in BOTH scopes, so it returns an empty
    group list with the body untouched rather than the "not evaluated" refusal — it
    is a no-op pattern, not an empty selection.

    Returns the SEED groups it repeated followed by the PLACED groups it applied
    (application order), so an outer ``features``-scope mirror or pattern repeats the
    whole pattern, seed included, rather than only its copies (RESEARCH,
    PATTERN-GRID — the December benchmark's 3-of-4 boss grid).
    The active body is replaced only after EVERY selected feature applied, so a
    mid-sequence failure leaves the last-good body untouched (§4.3).
    """
    for ref in scope.features:
        if ref.feature_id not in state.scoped_feature_types:
            return FeatureError(
                code="reference_unresolved",
                message=(
                    "A feature picked for this pattern is missing, suppressed, "
                    "failed, or later in the tree. Edit the pattern and pick its "
                    "features again."
                ),
                upstream_feature_id=ref.feature_id,
            )

    check_pattern_count(geometry.count)
    placement = _placement(geometry, axis)
    count = placement.total
    labels = [instance_label(label) for label in placement.labels]
    seeds: list[RecordedToolGroup] = []
    applied: list[RecordedToolGroup] = []
    generated: list[tuple[Face, str | None]] = []
    copied: list[tuple[Face, str | None]] = []
    seen: set[tuple[uuid.UUID, int]] = set()
    body = active
    chain = _active_chain(state)
    for feature_id in _selection_in_tree_order(scope.features, state):
        record = state.feature_tools.get(feature_id)
        if record is None:
            kind = state.scoped_feature_types[feature_id]
            return FeatureError(
                code="pattern_feature_unsupported",
                message=(
                    f"{a_feature(kind)} cannot be patterned on its own, because it "
                    "only changes a body and adds or removes no shape of its own. "
                    "Pattern the feature it works on, or pattern the whole body."
                ),
                upstream_feature_id=feature_id,
            )
        if record.body_id != state.active_body_id:
            return FeatureError(
                code="pattern_feature_other_body",
                message=(
                    "The picked feature belongs to a different body from the one "
                    "this pattern works on. Pattern it right after that body is "
                    "made, or pattern the whole body."
                ),
                upstream_feature_id=feature_id,
            )
        for group in _unseen_groups(record.groups, seen):
            seeds.append(group)
            placed = fit_copies(placement.apply(list(group.tools)), group.ends, body)
            if not placed:
                continue  # count == 1 — the documented no-op, not a refusal
            try:
                if group.op == "cut":
                    body = cut_placed_tools(body, placed, count, chain=chain)
                else:
                    body = fuse_placed_tools(body, placed, count, chain=chain)
            except PatternUnreachableError:
                return FeatureError(
                    code="pattern_feature_unreachable",
                    message=(
                        "The copies of the picked cut all miss the body, so the "
                        "pattern would remove nothing. Check the spacing, the "
                        "angle and the direction."
                    ),
                    upstream_feature_id=feature_id,
                )
            except PatternDisjointError as exc:
                return FeatureError(
                    code="pattern_disjoint",
                    message=str(exc),
                    upstream_feature_id=feature_id,
                )
            except PatternError as exc:
                return FeatureError(
                    code="pattern_failed",
                    message=str(exc),
                    upstream_feature_id=feature_id,
                )
            # The PLACED solids are recorded after the seeds: an outer pattern or
            # mirror repeats the seed AND what this one placed (PATTERN-GRID).
            names = placed_names(pattern_id, group, placed, labels)
            generated.extend(pair for hook in names for pair in hook)
            known = described_copies(pattern_id, group, placed, labels)
            copied.extend(pair for hook in known for pair in hook)
            applied.append(
                RecordedToolGroup(
                    group.op,
                    placed,
                    [_names(h) for h in names],
                    described=[_names(h) for h in known],
                    ends=group.ends,
                )
            )

    if placement.labels and not applied:
        return FeatureError(
            code="pattern_feature_not_evaluated",
            message=(
                "The picked features give this pattern nothing to repeat. Check "
                "the selection: a pattern with a count of 1 adds no copies."
            ),
        )

    if applied:
        state.set_active_body(body, generated, copied=copied, volume=chain.volume)
    return [*seeds, *applied]


def _unseen_groups(
    groups: Sequence[RecordedToolGroup], seen: set[tuple[uuid.UUID, int]]
) -> list[RecordedToolGroup]:
    """The non-empty *groups* not already repeated by this feature, marking them seen.

    A pattern or mirror records its seed groups ahead of its own (RESEARCH,
    PATTERN-GRID), so a selection that names both a feature and a pattern of it —
    ``[Hole1, Pattern1]``, the spelling that worked before the seed was recorded —
    reaches Hole1's group twice. Applying it twice would fuse or cut a coincident
    copy (a no-op at best, a kernel failure on coincident faces at worst), so each
    group is applied once, keyed by the ``origin`` its first recorder stamped on it.
    """
    fresh: list[RecordedToolGroup] = []
    for group in groups:
        if not group.tools:
            continue
        if group.origin is not None:
            if group.origin in seen:
                continue
            seen.add(group.origin)
        fresh.append(group)
    return fresh


def _evaluate_pattern(
    item: EvaluatedFeatureInput, state: EvaluationState
) -> FeatureError | None:
    """Array a source solid into a linear row / circular ring — union OR cut (§4.3).

    v1 DESIGN DECISION (docs/GEOMETRY-QA.md 2026-07-12/2026-07-13): a pattern
    places rigid copies of a source solid about world-space direction/axis
    vectors (no picked sub-geometry — independent of topological naming, #1), so
    like fillet/chamfer it needs a prior body-affecting feature
    (``no_target_body`` otherwise). Two combine modes, inferred (option a) from
    the IMMEDIATELY-preceding body-affecting feature (:func:`_pattern_cut_tools` —
    the pattern's rule, deliberately narrower than the mirror's):

    * when it is an extrude-CUT or a Hole (a bolt-circle hole, a lightening hole —
      BACKLOG #3 / FINDINGS #1 / showcase F1), the copies of that cut's tool are
      REMOVED at each placement, so one hole-cut + pattern makes N holes, not N
      bodies;
    * otherwise the copies of the WHOLE current body are UNIONED into the chain
      (the original add-pattern, unchanged — BACKLOG #7).

    v2 (docs/design/pattern-scope.md): ``params.scope`` states WHAT is repeated, so
    neither inference above is consulted when the tree says. ``scope.kind ==
    "features"`` dispatches to :func:`_evaluate_pattern_features`; ``scope.kind ==
    "body"`` — which is also what a persisted pre-v2 pattern with no ``scope`` key
    normalises to — runs the v1 body below VERBATIM. That is why the four shipped
    pattern goldens' byte identity is STRUCTURAL rather than measured (§2.1): the
    ``body`` branch dispatches to code this work did not touch.

    ``scope.whole`` (PATTERN-BODY-AFTER-CUT, RESEARCH §42), written on every new
    ``body`` pattern, skips the inference and always repeats the whole body.

    Every pattern value is validated in :mod:`geometry.kernel.pattern` and mapped
    1:1 to a per-feature ``pattern_*`` code — bad count/spacing/direction/axis/
    angle, ``pattern_disjoint`` (instances do not merge into / the cut severs one
    solid), or the kernel ``pattern_failed`` (incl. a cut that removes the whole
    body). Both scopes are validated by the SAME guards, which is the reason the
    ``features`` branch sits inside this ``try`` rather than owning a second copy.
    The active body is only replaced on success (strict-prefix rule tessellates the
    last-good body, §4.3).
    """
    feature = item.feature
    assert isinstance(feature, PatternFeature), "registry dispatches on type='pattern'"

    active = state.active_body
    if active is None:
        return FeatureError(
            code="no_target_body",
            message=(
                "A pattern needs a body. Add a feature that makes one before this "
                "pattern."
            ),
        )

    scope = feature.params.scope
    geometry = feature.params.pattern
    axis = _resolve_axis(geometry, state)
    if isinstance(axis, FeatureError):
        return axis
    tools = (
        None
        if isinstance(scope, PatternFeaturesScope) or scope.whole
        else _pattern_cut_tools(state)
    )
    placement: Placement | None = None
    try:
        if isinstance(scope, PatternFeaturesScope):
            applied = _evaluate_pattern_features(
                scope, state, active, geometry, item.id, axis
            )
            if isinstance(applied, FeatureError):
                return applied
            # Record what this pattern applied so an OUTER `features`-scope pattern
            # or mirror can repeat/reflect it. Opt-in (no-op unless selected).
            state.record_feature_tool_groups(item.id, applied)
            return None
        copies: list[BodyShape] = []
        placed_tools: list[BodyShape] = []
        chain = _active_chain(state)
        check_pattern_count(geometry.count)
        if _total_count(geometry) > 1:
            placement = _placement(geometry, axis)
            if tools is not None:
                ends = state.last_cut_ends
                placement = fitted(placement, tools, ends, active)
        patterned = _apply_pattern(
            active, geometry, tools, copies, chain, placement, placed_tools
        )
    except PatternCountError as exc:
        return FeatureError(code="pattern_bad_count", message=str(exc))
    except PatternSpacingError as exc:
        return FeatureError(code="pattern_bad_spacing", message=str(exc))
    except (PatternDirectionError, PatternParallelError) as exc:
        return FeatureError(code="pattern_bad_direction", message=str(exc))
    except PatternAxisError as exc:
        return FeatureError(code="pattern_bad_axis", message=str(exc))
    except PatternAngleError as exc:
        return FeatureError(code="pattern_bad_angle", message=str(exc))
    except PatternDisjointError as exc:
        return FeatureError(code="pattern_disjoint", message=str(exc))
    except PatternError as exc:
        return FeatureError(code="pattern_failed", message=str(exc))
    # Record BEFORE the body is replaced: the contribution is derived from the
    # PRE-pattern body (the source the placements were made from), exactly as a cut
    # records its tools from the pre-cut body (FINDINGS #1/#3). Opt-in, so an
    # unreferenced pattern pays neither the placement rebuild nor the retention.
    labels: tuple[tuple[int, int], ...] = () if placement is None else placement.labels
    names = [instance_label(label) for label in labels]
    # A repeated CUT leaves the names references resolve by alone: its copies are
    # only described (BodyNames.copies). A repeated body names its instances.
    generated = (
        body_copy_names(item.id, names[: len(copies)], state, active, copies)
        if tools is None
        else ()
    )
    copied = body_scope_descriptions(
        item.id, names, state, active, copies, placed_tools
    )
    if item.id in state.tool_scope_ids:
        contribution = _pattern_contribution(active, geometry, tools, placement)
        if contribution.op == "cut":
            contribution = replace(contribution, ends=state.last_cut_ends)
        seed = _body_pattern_seed(state, active, contribution, tools, item.id)
        groups = _describe_pattern(item.id, state, seed, contribution, names)
        state.set_active_body(patterned, generated, copied=copied, volume=chain.volume)
        state.record_feature_tool_groups(item.id, groups)
        return None
    state.set_active_body(patterned, generated, copied=copied, volume=chain.volume)
    return None


#: Feature kinds a ``features``-scope mirror can reflect
#: (docs/design/mirror-semantics.md §4.7): those whose contribution is a RIGID TOOL
#: plus one boolean. Everything else is refused with a typed
#: ``mirror_feature_unsupported`` — every MODIFIER (fillet/chamfer/shell/draft and
#: the sheet-metal fold/flange/relief family) has a RESULT and no tool, and §4.3
#: refuses those in writing rather than approximating them with a
#: ``before.cut(after)`` delta sliver: that sliver is only the right removal where
#: the reflected side is CONGRUENT to the original, and elsewhere it cuts a groove
#: that is a fillet of nothing — a valid, closed, plausible, WRONG body (the
#: silent-retarget failure class, and strictly worse than an error because a user's
#: own part has no golden). A ``boolean`` is refused because its contribution is a
#: two-body operation, not a tool. Membership here is necessary, not sufficient: a
#: reflectable kind must ALSO have recorded tools (a ``body``-scope mirror is a
#: ``mirror`` that records nothing, §4.6).
_MIRROR_REFLECTABLE_TYPES: frozenset[str] = frozenset(
    {
        "extrude",
        "revolve",
        "sweep",
        "pipe",
        "loft",
        "rib",
        "hole",
        "pattern",
        "mirror",
        "import",
    }
)


def _selection_in_tree_order(
    refs: Sequence[FeatureRef], state: EvaluationState
) -> list[uuid.UUID]:
    """The selected ids in EVALUATION order, ignoring the array order (§8.1).

    Array order is UI-incidental (it depends on the order the user ctrl-clicked), so
    honouring it would make identical models tessellate to different bytes; tree
    order replays the selected sub-chain in the same relative order the original side
    was built in, which is what makes composition sound (chain A's hole-then-boss
    reflects as cut-then-fuse, matching the original). ``scoped_feature_types`` is
    insertion-ordered by evaluation, so filtering it IS tree order — a total order
    derived from the tree, hence a pure function of it (RESEARCH §9).

    Takes the refs rather than a scope object so the mirror and the pattern share
    ONE definition of "tree order" (pattern-scope §6) — the determinism rule is the
    same rule, and two copies of it could drift.
    """
    selected = {ref.feature_id for ref in refs}
    return [fid for fid in state.scoped_feature_types if fid in selected]


def _evaluate_mirror_features(
    scope: MirrorFeaturesScope,
    state: EvaluationState,
    active: BodyShape,
    plane: Plane,
    mirror_id: uuid.UUID,
) -> FeatureError | list[RecordedToolGroup]:
    """Reflect the RECORDED TOOLS of an explicit feature selection (v2, §4).

    The v2 mechanism, uniform across kinds: for each selected feature in TREE order
    (§8.1), reflect the rigid tool solid(s) it recorded at its OWN evaluation and
    re-apply THAT feature's own boolean — ``fuse`` for an additive contributor,
    ``cut`` for a subtractive one. Parameters are never re-derived, which is what
    keeps a reflected circular pattern correct (§4.5) and what makes this shippable
    without any topological-naming machinery: no reference is resolved on the
    reflected side (§7.1), so there is no new ``subshape_unresolved`` /
    ``subshape_ambiguous`` surface and stage-1's residual silent-retarget hole is not
    widened.

    Typed per-feature refusals (§8.2), each pinned to the offending SELECTED feature
    via ``upstream_feature_id`` so the UI can name the true cause:

    * ``reference_unresolved`` — the id is not a feature of this evaluated prefix
      (documents 422s a forward/self/missing ref at write time; this is the backstop);
    * ``mirror_feature_unsupported`` — the named kind has no reflectable
      contribution: a MODIFIER (§4.3), a non-body-affecting ``sketch``/``datum``
      (§4.4), a ``boolean``, or a ``body``-scope MIRROR (§4.6 — its contribution is a
      whole-body reflection whose delta is not a tool; converting the inner mirror to
      a ``features`` scope makes the 4-fold quadrant nesting work);
    * ``mirror_feature_other_body`` — the tools were recorded against a different
      body than the active one (§MB-0: material from body A never crosses into B);
    * ``mirror_feature_unreachable`` — a reflected cut removes nothing. v1 had to
      fall back to ``mirror_union`` there because it was guessing between two
      workflows; an explicit selection has nothing to guess, so this is an honest
      error (§4.2);
    * ``mirror_feature_not_evaluated`` — nothing was recorded for any selected
      feature, so the mirror would be a silent no-op (the no-silent-no-op rule that
      also motivates ``min_length=1``).

    Returns the SEED groups it reflected followed by the REFLECTED groups it applied
    (in application order) so the caller can record them for an OUTER mirror to
    reflect in turn (seed included since PATTERN-GRID) — a composition of two
    reflections is an exact isometry, so ``features: [base, hole, mirror1]`` populates
    all four quadrants exactly (§4.6). The active body is replaced only after EVERY
    selected feature applied, so a mid-sequence failure leaves the last-good body
    untouched (§4.3).
    """
    for ref in scope.features:
        if ref.feature_id not in state.scoped_feature_types:
            return FeatureError(
                code="reference_unresolved",
                message=(
                    "A feature picked for this mirror is missing, suppressed, "
                    "failed, or later in the tree. Edit the mirror and pick its "
                    "features again."
                ),
                upstream_feature_id=ref.feature_id,
            )

    seeds: list[RecordedToolGroup] = []
    applied: list[RecordedToolGroup] = []
    copied: list[tuple[Face, str | None]] = []
    generated: list[tuple[Face, str | None]] = []
    seen: set[tuple[uuid.UUID, int]] = set()
    body = active
    chain = _active_chain(state)
    for feature_id in _selection_in_tree_order(scope.features, state):
        record = state.feature_tools.get(feature_id)
        if record is None:
            kind = state.scoped_feature_types[feature_id]
            return FeatureError(
                code="mirror_feature_unsupported",
                message=(
                    f"{a_feature(kind)} cannot be mirrored on its own, because it "
                    "only changes a body and adds or removes no shape of its own. "
                    "Mirror the feature it works on, or mirror the whole body."
                ),
                upstream_feature_id=feature_id,
            )
        if record.body_id != state.active_body_id:
            return FeatureError(
                code="mirror_feature_other_body",
                message=(
                    "The picked feature belongs to a different body from the one "
                    "this mirror works on. Mirror it right after that body is "
                    "made, or mirror the whole body."
                ),
                upstream_feature_id=feature_id,
            )
        for group in _unseen_groups(record.groups, seen):
            seeds.append(group)
            try:
                reflected = fit_copies(
                    reflect_tools(group.tools, plane), group.ends, body
                )
                if group.op == "cut":
                    body = cut_reflected_tools(body, reflected, chain=chain)
                else:
                    body = fuse_reflected_tools(body, reflected, chain=chain)
            except MirrorUnreachableError:
                return FeatureError(
                    code="mirror_feature_unreachable",
                    message=(
                        "The mirrored cut misses the body, so it would remove "
                        "nothing. Check the mirror plane, or mirror the whole body."
                    ),
                    upstream_feature_id=feature_id,
                )
            except MirrorError as exc:
                return FeatureError(
                    code="mirror_failed",
                    message=str(exc),
                    upstream_feature_id=feature_id,
                )
            # The REFLECTED solids, recorded after the seeds: a nested mirror
            # reflects the seed and what this one placed (§4.6, PATTERN-GRID).
            # Retained only when some outer verb named this feature.
            names = [
                copied_names(mirror_id, "m", tool, group.names_of(i), image)
                for i, (tool, image) in enumerate(
                    zip(group.tools, reflected, strict=True)
                )
            ]
            generated.extend(pair for hook in names for pair in hook)
            known = described_copies(mirror_id, group, reflected, ["m"])
            copied.extend(pair for hook in known for pair in hook)
            applied.append(
                RecordedToolGroup(
                    group.op,
                    reflected,
                    [_names(h) for h in names],
                    described=[_names(h) for h in known],
                    ends=group.ends,
                )
            )

    if not applied:
        return FeatureError(
            code="mirror_feature_not_evaluated",
            message=(
                "The picked features give this mirror nothing to reflect. Check "
                "the selection: a pattern with a count of 1 adds no copies."
            ),
        )

    state.set_active_body(body, generated, copied=copied, volume=chain.volume)
    return [*seeds, *applied]


def _evaluate_mirror(
    item: EvaluatedFeatureInput, state: EvaluationState
) -> FeatureError | None:
    """Reflect the current body about a plane — cut-aware or reflect-and-union (§4.3).

    v1 DESIGN DECISION (docs/GEOMETRY-QA.md): a mirror reflects the CURRENT
    evaluated body about ``plane``. Like fillet/chamfer/pattern it needs a prior
    body-affecting feature (``no_target_body`` otherwise). The mirror plane is
    resolved through the SAME :func:`resolve_sketch_plane` funnel a sketch uses (an
    origin datum name or an earlier ``datum`` feature — no new plane taxonomy), so
    a plane that names a missing / later / non-datum feature is a
    ``reference_unresolved`` pinned to the referenced feature (documents rejects it
    at write time; geometry re-checks because it must not trust its callers).

    v2 (docs/design/mirror-semantics.md): ``params.scope`` states WHAT is reflected.
    ``scope.kind == "features"`` dispatches to :func:`_evaluate_mirror_features`;
    ``scope.kind == "body"`` — which is also what a persisted pre-v2 mirror with no
    ``scope`` key normalises to — runs the v1 body below VERBATIM. That is why the
    shipped mirror goldens' byte identity is STRUCTURAL rather than measured (§3.2 /
    §6.1): the elegant unification ("mirror the body" == "mirror every preceding
    body-affecting feature") is available and REFUSED, because the goldens assert
    byte-identical GLB, which is sensitive to B-rep face ORDER, and the two paths
    hand OCCT different boolean sequences. Keeping both branches costs one ``if``
    and buys the guarantee.

    Two combine modes, chosen from the MOST RECENT cut of this body
    (:func:`_mirror_cut_tools`) — the same cut-awareness the pattern has, but
    tracked past intervening features, because for a mirror the fallback DESTROYS
    geometry rather than merely reading the request differently (FINDINGS #1 and
    CM-1: both verbs reasoned about the body chain without cut-awareness, and the
    mirror's shadowed case erased the hole):

    * when this body has a cut on record, the mirror reflects THAT CUT's tool(s)
      about ``plane`` and removes them (:func:`mirror_cut`), so a plate with a hole
      on one side mirrors to a plate with a hole on BOTH sides — the #1 mirror use
      case — and it keeps doing so when an unrelated chamfer / fillet / boss sits
      between the cut and the mirror (CM-1). Reflecting the whole filled body and
      unioning would instead FILL the original hole (the featureless-brick bug);
    * otherwise the mirror reflects the WHOLE current body and BOOLEAN-UNIONS the
      reflection into the body chain (:func:`mirror_union` — option B, the
      reflective sibling of the ADD pattern, unchanged). UNLIKE a pattern this union
      may be a DISJOINT two-lump body (the reflection of a body that clears the
      plane — a valid ``2V`` multi-body, §MB-0), an OVERLAPPING merge, or the
      unchanged body (a symmetric source).

    ``scope.whole`` (PATTERN-BODY-AFTER-CUT, RESEARCH §42), written on every new
    ``body`` mirror, always takes the second mode.

    A degenerate reflection / failed union or cut is a per-feature ``mirror_failed``
    error; the active body is only replaced on success (strict-prefix rule
    tessellates the last-good body, §4.3).
    """
    feature = item.feature
    assert isinstance(feature, MirrorFeature), "registry dispatches on type='mirror'"

    active = state.active_body
    if active is None:
        return FeatureError(
            code="no_target_body",
            message=(
                "A mirror needs a body. Add a feature that makes one before this "
                "mirror."
            ),
        )

    plane = resolve_sketch_plane(feature.params.plane, state)
    if isinstance(plane, FeatureError):
        return plane

    scope = feature.params.scope
    if isinstance(scope, MirrorFeaturesScope):
        applied = _evaluate_mirror_features(scope, state, active, plane, item.id)
        if isinstance(applied, FeatureError):
            return applied
        # Record what this mirror applied so an OUTER `features`-scope mirror can
        # reflect it (the 4-fold quadrant workflow, §4.6). Opt-in.
        state.record_feature_tool_groups(item.id, applied)
        return None

    tools = None if scope.whole else _mirror_cut_tools(state)
    chain = _active_chain(state)
    try:
        if tools is not None:
            whole: list[BodyShape] = []
            placed: list[BodyShape] = []
            mirrored = mirror_cut(
                active,
                tools,
                plane,
                ends=state.last_cut_ends,
                images=whole,
                placed=placed,
                chain=chain,
            )
            # The names references resolve by are left alone: the copies are
            # only described (BodyNames.copies).
            generated: NameHook = ()
        else:
            whole, placed = [], []
            mirrored = mirror_union(active, plane, images=whole, chain=chain)
            generated = body_copy_names(item.id, ["m"], state, active, whole)
        copied = body_scope_descriptions(item.id, ["m"], state, active, whole, placed)
        state.set_active_body(mirrored, generated, copied=copied, volume=chain.volume)
    except MirrorError as exc:
        return FeatureError(code="mirror_failed", message=str(exc))
    return None
