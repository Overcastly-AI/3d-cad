"""What a failed feature stops, and what still builds (docs/RESEARCH.md §38).

SolidWorks and Fusion 360 skip a failed feature and build the rest; only what
depends on it fails, naming it. The evaluator (:mod:`geometry.features.tree`)
keeps the failed features in :attr:`EvaluationState.failures` and asks this
module two questions about each later feature:

* BEFORE it runs, :func:`blocked_by`: does it name a failed feature, pick a face
  or edge one made, work on a body one would have chosen, or find its geometry
  by searching a body one would have changed?
* AFTER it failed, :func:`explain_failure`: could the failed feature be why?

Between the two, a feature with picks resolves them under a STRICT
:class:`~geometry.kernel.resolution.ResolutionTally`, which refuses the
best-effort tiers: a missing feature is exactly what makes them land on a
different face. Nothing here runs while no feature has failed (or, for picks
made after a suppressed feature, while none is suppressed).
"""

import uuid
from collections.abc import Mapping, Set

from loft_wire.features import (
    BooleanFeature,
    ChamferFeature,
    CircularPatternParamsV1,
    CylinderFaceAxisRef,
    DraftFeature,
    EdgeSubshapeRef,
    EvaluatedFeatureInput,
    EvaluateTreeResult,
    ExtrudeFeature,
    FeatureEnvelope,
    FeatureError,
    FeatureRef,
    FeatureResult,
    FilletFeature,
    HoleFeature,
    ImportFeature,
    LoftFeature,
    MirrorBodyScope,
    MirrorFeature,
    PatternBodyScope,
    PatternFeature,
    PickedEdgesSelector,
    PipeFeature,
    RevolveFeature,
    RibFeature,
    SheetMetalBaseFlangeFeature,
    SheetMetalCornerReliefFeature,
    SheetMetalEdgeFlangeFeature,
    SheetMetalHemFeature,
    ShellFeature,
    Sketch3DFeature,
    SubshapeRef,
    SweepFeature,
    iter_feature_refs,
)

from geometry.features.dispatch import BODY_AFFECTING_TYPES
from geometry.features.nouns import feature_noun
from geometry.features.state import EvaluationState, FailedFeature

#: The code of a feature not built because one it depends on failed. It rides on
#: a ``skipped`` result; ``upstream_feature_id`` is the feature that FAILED.
WAITING = "waiting_for_feature"

_PICK_NOT_FOUND = frozenset({"subshape_unresolved", "subshape_ambiguous"})

#: Refusals raised before any kernel operation, so the state is untouched and
#: the evaluator need not go back to a clean copy of it.
_READ_ONLY_CODES = _PICK_NOT_FOUND | {
    "feature_type_unsupported",
    "no_prior_body",
    "no_target_body",
    "reference_unresolved",
    "references_suppressed",
    "subshapes_on_several_bodies",
    WAITING,
}

#: Failures of a feature's own sketch or numbers: no earlier feature is why.
_OWN_CODES = frozenset(
    {
        "feature_type_unsupported",
        "hole_cbore_invalid",
        "hole_csink_invalid",
        "hole_invalid_diameter",
        "hole_thread_mismatch",
        "hole_thread_unsupported",
        "import_no_solid",
        "import_parse_failed",
        "import_parse_timeout",
        "pattern_bad_angle",
        "pattern_bad_count",
        "pattern_bad_direction",
        "pattern_bad_spacing",
        "profile_not_closed",
        "profile_unsupported",
        "reference_unresolved",
        "rib_line_closed",
        "rib_line_unsupported",
    }
)

#: Failures that may not repeat (a clock, or an exception nobody expected): the
#: result is not a pure function of the tree, so it is never cached.
_MAY_NOT_REPEAT = frozenset({"evaluation_failed", "import_parse_timeout"})

#: Failed features that would have made no wall for To Next or a rib to stop at.
_MAKES_NO_WALL = frozenset({"fillet", "chamfer", "draft"})


def _waiting(root: uuid.UUID, why: str) -> FeatureError:
    return FeatureError(
        code=WAITING,
        message=f"{why} Fix that feature first.",
        upstream_feature_id=root,
    )


def _axis_anchor(feature: FeatureEnvelope) -> FeatureRef | None:
    """A picked cylinder axis' anchor: a whole-feature ref in form, but only the
    tip of the tree at pick time, like a picked face's."""
    if isinstance(feature, PatternFeature):
        pattern = feature.params.pattern
        if isinstance(pattern, CircularPatternParamsV1) and isinstance(
            pattern.axis_ref, CylinderFaceAxisRef
        ):
            return pattern.axis_ref.anchor
    return None


def named_features(feature: FeatureEnvelope) -> list[uuid.UUID]:
    """The features *feature* names outright (rule 1), in field order."""
    anchor = _axis_anchor(feature)
    return [
        ref.feature_id
        for ref in iter_feature_refs(feature)
        if isinstance(ref, FeatureRef) and ref is not anchor
    ]


def _picks(feature: FeatureEnvelope) -> list[SubshapeRef | EdgeSubshapeRef]:
    return [
        ref
        for ref in iter_feature_refs(feature)
        if isinstance(ref, SubshapeRef | EdgeSubshapeRef)
    ]


def _anchors(feature: FeatureEnvelope) -> list[uuid.UUID]:
    anchor = _axis_anchor(feature)
    found = [ref.feature_id for ref in _picks(feature)]
    return found if anchor is None else [*found, anchor.feature_id]


def _pick_names(feature: FeatureEnvelope) -> list[str]:
    names = [ref.selector.signature.topo_name for ref in _picks(feature)]
    if isinstance(feature, PatternFeature):
        pattern = feature.params.pattern
        if isinstance(pattern, CircularPatternParamsV1) and isinstance(
            pattern.axis_ref, CylinderFaceAxisRef
        ):
            names.append(pattern.axis_ref.signature.topo_name)
    return [name for name in names if name is not None]


def _made_by(feature: FeatureEnvelope, ids: Set[uuid.UUID]) -> uuid.UUID | None:
    """The first of *ids* that a picked face or edge's history name mentions,
    in pick order and then by its place in the name."""
    for name in _pick_names(feature):
        found = {name.find(str(i)): i for i in ids if str(i) in name}
        if found:
            return found[min(found)]
    return None


def suppressed_reference(
    feature: FeatureEnvelope, suppressed: Set[uuid.UUID]
) -> uuid.UUID | None:
    """The suppressed feature *feature* cannot build without: one it names
    outright, or one that made a face or edge picked after a suppressed feature.
    A pick made after a feature that is NOT suppressed resolves as it always
    has, even where its name mentions a suppressed one: such parts build today."""
    if not suppressed:
        return None
    for feature_id in named_features(feature):
        if feature_id in suppressed:
            return feature_id
    if suppressed_anchor(feature, suppressed) is None:
        return None
    return _made_by(feature, suppressed)


def suppressed_anchor(
    feature: FeatureEnvelope, suppressed: Set[uuid.UUID]
) -> uuid.UUID | None:
    """The first suppressed feature a pick of *feature* was made after. The
    pick may still be of another feature's face, so it is tried, strictly."""
    if not suppressed:
        return None
    return next((a for a in _anchors(feature) if a in suppressed), None)


def references_suppressed(upstream: uuid.UUID) -> FeatureError:
    """A ``references_suppressed`` error pinned to the suppressed *upstream*."""
    return FeatureError(
        code="references_suppressed",
        message=(
            "This feature uses a suppressed feature. Unsuppress that "
            "feature, or edit this one to use something else."
        ),
        upstream_feature_id=upstream,
    )


def _searches_body(feature: FeatureEnvelope) -> bool:
    """Whether *feature* finds what it works on by searching the whole body."""
    match feature:
        case PatternFeature():
            return isinstance(feature.params.scope, PatternBodyScope)
        case MirrorFeature():
            return isinstance(feature.params.scope, MirrorBodyScope)
        case FilletFeature() | ChamferFeature():
            return not isinstance(feature.params.edges, PickedEdgesSelector)
        case _:
            return False


def _searches_for_a_wall(feature: FeatureEnvelope) -> bool:
    if isinstance(feature, RibFeature):
        return True
    return isinstance(feature, ExtrudeFeature) and feature.params.extent == "to_next"


def _uses_active_body(feature: FeatureEnvelope) -> bool:
    """Whether *feature* works on whichever body is active, naming none."""
    match feature:
        case (
            ExtrudeFeature()
            | RevolveFeature()
            | SweepFeature()
            | PipeFeature()
            | LoftFeature()
        ):
            if feature.params.operation == "add":
                return feature.params.merge
            return feature.params.cut_bodies is None
        case SheetMetalBaseFlangeFeature():
            return feature.params.merge
        case FilletFeature() | ChamferFeature():
            return not isinstance(feature.params.edges, PickedEdgesSelector)
        case ShellFeature() | DraftFeature():
            return not feature.params.faces.refs
        case Sketch3DFeature():
            return bool(_picks(feature))
        case (
            RibFeature()
            | PatternFeature()
            | MirrorFeature()
            | SheetMetalEdgeFlangeFeature()
            | SheetMetalHemFeature()
            | SheetMetalCornerReliefFeature()
        ):
            return True
        case _:
            return False


def _would_choose_active_body(feature: FeatureEnvelope, state: EvaluationState) -> bool:
    """Whether *feature*, had it built, might have left another body active."""
    match feature:
        case ImportFeature():
            return True
        case BooleanFeature():
            return feature.params.target.feature_id != state.active_body_id
        case (
            ExtrudeFeature()
            | RevolveFeature()
            | SweepFeature()
            | PipeFeature()
            | LoftFeature()
        ) if feature.params.operation == "cut":
            return feature.params.cut_bodies is not None and len(state.bodies) > 1
        case (
            ExtrudeFeature()
            | RevolveFeature()
            | SweepFeature()
            | PipeFeature()
            | LoftFeature()
            | SheetMetalBaseFlangeFeature()
        ):
            return not feature.params.merge or state.active_body_id is None
        case (
            HoleFeature()
            | FilletFeature()
            | ChamferFeature()
            | ShellFeature()
            | DraftFeature()
        ):
            return not _uses_active_body(feature) and len(state.bodies) > 1
        case _:
            return False


def _last_body_failure(
    failures: Mapping[uuid.UUID, FailedFeature], *, walls_only: bool = False
) -> uuid.UUID | None:
    """The root of the latest failed body feature (that would have made a wall)."""
    for failed in reversed(list(failures.values())):
        if failed.body and not (walls_only and failed.type in _MAKES_NO_WALL):
            return failed.root
    return None


def body_is_incomplete(state: EvaluationState) -> bool:
    """Whether a body feature before this point failed, so picks are strict."""
    return any(failed.body for failed in state.failures.values())


def blocked_by(feature: FeatureEnvelope, state: EvaluationState) -> FeatureError | None:
    """Why *feature* must wait for a failed one, or ``None`` to try it."""
    failures = state.failures
    if not failures:
        return None
    for feature_id in named_features(feature):
        if feature_id in failures:
            return _waiting(
                failures[feature_id].root,
                "This feature was not built, because it uses a feature that failed.",
            )
    made = _made_by(feature, failures.keys())
    if made is not None:
        return _waiting(
            failures[made].root,
            "This feature was not built, because the face or edge it was picked on "
            "belongs to a feature that failed.",
        )
    if state.active_body_lost is not None and _uses_active_body(feature):
        return _waiting(
            state.active_body_lost,
            "This feature was not built, because the body it works on depends on a "
            "feature that failed.",
        )
    if state.active_body_lost is not None and any(
        ref.selector.signature.topo_name is None for ref in _picks(feature)
    ):
        # A failed feature may have made the picked body, and a pick from before
        # history names cannot say it did not.
        return _waiting(
            state.active_body_lost,
            "This feature was not built, because the body its picked face or edge "
            "is on may depend on a feature that failed.",
        )
    whole = _last_body_failure(failures) if _searches_body(feature) else None
    if whole is not None:
        return _waiting(
            whole,
            f"This {feature_noun(feature.type)} was not built, because it works on "
            "the whole body and a feature before it failed. Built now, it could "
            "take the wrong edges or shape.",
        )
    if _searches_for_a_wall(feature):
        wall = _last_body_failure(failures, walls_only=True)
        if wall is not None:
            return _waiting(
                wall,
                f"This {feature_noun(feature.type)} was not built, because it stops "
                "at the next face and a feature before it failed. Built now, it "
                "could stop at the wrong one.",
            )
    return None


def pick_was_lost(error: FeatureError) -> bool:
    """Whether *error* says a picked face or edge, or its body, is not there."""
    return error.code in _PICK_NOT_FOUND | {"no_prior_body", "no_target_body"}


def incomplete_part(result: EvaluateTreeResult) -> FeatureError | None:
    """Why the body of *result* is not the whole part, or ``None`` when it is:
    what an assembly or a drawing of the part must say about it."""
    failed = next((f for f in result.features if f.status == "error"), None)
    if failed is None:
        return None
    missing = sum(f.status in ("error", "skipped") for f in result.features)
    count = "1 feature was" if missing == 1 else f"{missing} features were"
    why = "" if failed.error is None else f" The first problem: {failed.error.message}"
    return FeatureError(
        code="part_incomplete",
        message=f"{count} not built, so the part is not complete.{why}",
        upstream_feature_id=failed.feature_id,
    )


def explain_failure(
    item: EvaluatedFeatureInput, error: FeatureError, state: EvaluationState
) -> FeatureError:
    """*error* with an earlier failed feature named as its cause, where it can be.

    A pick that was not found for certain waits for the failed feature. Another
    failure of a BODY feature keeps its own code and words, and names the failed
    feature too: the body it was tried on lacks that feature's shape."""
    failures = state.failures
    root = _last_body_failure(failures)
    if root is None or error.code == WAITING:
        return error
    if error.code in _PICK_NOT_FOUND:
        anchor = next((a for a in _anchors(item.feature) if a in failures), None)
        return _waiting(
            root if anchor is None else failures[anchor].root,
            "This feature was not built: a feature before it failed, and without it "
            "Loft cannot tell for certain which face or edge was picked.",
        )
    own_sketch = error.upstream_feature_id in state.solved_sketches
    if (
        item.feature.type not in BODY_AFFECTING_TYPES
        or error.code in _OWN_CODES
        or own_sketch
    ):
        return error
    return error.model_copy(
        update={
            "message": f"{error.message} A feature before this one failed, which may "
            "be why. Fix that one first.",
            "upstream_feature_id": root,
        }
    )


def left_state_untouched(item: EvaluatedFeatureInput, error: FeatureError) -> bool:
    """Whether *error* was raised before any kernel operation on the bodies."""
    return error.code in _READ_ONLY_CODES or item.feature.type in {
        "datum",
        "sketch",
        "sketch_3d",
    }


def may_not_repeat(error: FeatureError | None) -> bool:
    return error is not None and error.code in _MAY_NOT_REPEAT


def note_failure(
    item: EvaluatedFeatureInput, result: FeatureResult, state: EvaluationState
) -> None:
    """Record that *item* did not build (*result* says why)."""
    error = result.error
    waiting = result.status == "skipped" and error is not None
    root = error.upstream_feature_id if waiting and error is not None else None
    root = item.id if root is None else root
    state.failures[item.id] = FailedFeature(
        root=root,
        type=item.feature.type,
        body=item.feature.type in BODY_AFFECTING_TYPES,
    )
    if _would_choose_active_body(item.feature, state):
        state.active_body_lost = root


def note_built(item: EvaluatedFeatureInput, state: EvaluationState) -> None:
    """The active body is known again once a built feature chose one itself."""
    if state.active_body_lost is None:
        return
    feature = item.feature
    started = state.active_body_id == item.id
    chosen = isinstance(
        feature,
        BooleanFeature
        | HoleFeature
        | FilletFeature
        | ChamferFeature
        | ShellFeature
        | DraftFeature,
    ) and not _uses_active_body(feature)
    if started or chosen:
        state.active_body_lost = None
