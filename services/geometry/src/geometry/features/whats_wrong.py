"""Look for the real cause of a failed sketch feature, after it failed.

The kernel says only THAT a build failed. The usual causes of a failed extrude,
revolve, sweep or loft are in its sketches, and are cheap to check there: an
outline that crosses itself, a path drawn in the profile's own plane or crossing
itself, two loft sections in one plane. :func:`explain` replaces the general
message with the cause when one is FOUND, and points at the sketch; otherwise
the feature's own message (which says "may") stands.

Runs only for a feature that already failed, so a good rebuild pays nothing. The
work is capped by count, never by the clock, so the same tree always reads the
same message. The error's code never changes.
"""

from collections.abc import Sequence
from itertools import pairwise

from build123d import Plane
from loft_wire.features import (
    EvaluatedFeatureInput,
    ExtrudeFeature,
    FeatureError,
    FeatureRef,
    LoftFeature,
    RevolveFeature,
    SweepFeature,
)
from loft_wire.sketch import SketchEntity, SketchPoint

from geometry.features.nouns import feature_noun
from geometry.features.state import EvaluationState
from geometry.kernel.curve_crossing import crossing_point
from geometry.kernel.removal import walls_enter
from geometry.kernel.types import BodyShape

#: Codes that say "the kernel could not build this", whatever the cause. A code
#: that already names its cause (``profile_not_closed``, ``join_off_body``, ...)
#: is left alone. ``cut_removed_nothing`` is here because a profile that crosses
#: itself can cut nothing while lying over the part.
_UNEXPLAINED = frozenset(
    {
        "boolean_failed",
        "cut_removed_nothing",
        "evaluation_failed",
        "invalid_body",
        "loft_failed",
        "revolve_failed",
        "sweep_failed",
        "sweep_self_intersecting",
        "twist_failed",
    }
)

#: Planes closer than this (mm, and as the sine of the angle between them) are
#: the same plane.
_SAME_PLANE = 1e-6


def explain(
    item: EvaluatedFeatureInput, error: FeatureError, state: EvaluationState
) -> FeatureError:
    """*error*, with its cause in the message when a cheap check finds it."""
    missed, state.missed_cut = state.missed_cut, ((), ())  # hold no shapes past here
    if error.code not in _UNEXPLAINED:
        return error
    try:
        found = _cause(item, state)
        if (
            found is not None
            and error.code == "cut_removed_nothing"
            and not _over_the_part(*missed)
        ):
            return error  # the cut misses the part, whatever its profile
    except Exception:  # a diagnosis must never replace the failure it explains
        return error
    if found is None:
        return error
    message, sketch = found
    return error.model_copy(
        update={"message": message, "upstream_feature_id": sketch.feature_id}
    )


def _over_the_part(bodies: Sequence[BodyShape], tools: Sequence[BodyShape]) -> bool:
    """Does the cut that removed nothing pass through a body it was to cut?"""
    return any(walls_enter(body, tool) for body in bodies for tool in tools)


def _cause(
    item: EvaluatedFeatureInput, state: EvaluationState
) -> tuple[str, FeatureRef] | None:
    feature = item.feature
    noun = feature_noun(feature.type)
    if isinstance(feature, LoftFeature):
        return _loft_cause(feature.params.profiles, state)
    if not isinstance(feature, ExtrudeFeature | RevolveFeature | SweepFeature):
        return None
    profile = feature.params.profile
    at = _crossing(profile, state)
    if at is not None:
        return (
            f"The {noun} failed because its profile {at} in the sketch. Trim or "
            "move the lines that meet there.",
            profile,
        )
    if isinstance(feature, SweepFeature):
        return _path_cause(profile, feature.params.path, state)
    return None


def _path_cause(
    profile: FeatureRef, path: FeatureRef, state: EvaluationState
) -> tuple[str, FeatureRef] | None:
    if _same_plane(
        state.sketch_planes.get(profile.feature_id),
        state.sketch_planes.get(path.feature_id),
    ):
        return (
            "The sweep failed because its path is drawn in the same plane as its "
            "profile. Draw the path on a plane that crosses the profile.",
            path,
        )
    at = _crossing(path, state)
    if at is None:
        return None
    return (
        f"The sweep failed because its path {at} in the path sketch. Move the path "
        "so that it does not meet itself.",
        path,
    )


def _loft_cause(
    sections: Sequence[FeatureRef], state: EvaluationState
) -> tuple[str, FeatureRef] | None:
    for place, ref in enumerate(sections, start=1):
        at = _crossing(ref, state)
        if at is not None:
            return (
                f"The loft failed because section {place} {at} in its sketch. Trim "
                "or move the lines that meet there.",
                ref,
            )
    for place, (one, other) in enumerate(pairwise(sections), start=1):
        if (
            _curves(one, state)
            and _curves(other, state)
            and _same_plane(
                state.sketch_planes.get(one.feature_id),
                state.sketch_planes.get(other.feature_id),
            )
        ):
            return (
                f"The loft failed because sections {place} and {place + 1} are in "
                "the same plane, with no distance between them. Move one to a "
                "parallel plane.",
                other,
            )
    return None


def _curves(ref: FeatureRef, state: EvaluationState) -> list[SketchEntity]:
    solved = state.solved_sketches.get(ref.feature_id)
    if solved is None:
        return []
    return [
        entity
        for entity in solved.entities
        if not entity.construction and not isinstance(entity, SketchPoint)
    ]


def _crossing(ref: FeatureRef, state: EvaluationState) -> str | None:
    """Where the outline of sketch *ref* meets itself: ``crosses itself near
    (x, y)``, or ``crosses or touches`` when it may only touch."""
    at = crossing_point(_curves(ref, state))
    if at is None:
        return None
    x, y = (round(value, 2) + 0.0 for value in (at.x, at.y))  # never "-0"
    verb = "crosses" if at.crosses else "crosses or touches"
    return f"{verb} itself near ({x:g}, {y:g})"


def _same_plane(one: Plane | None, other: Plane | None) -> bool:
    if one is None or other is None:
        return False
    if one.z_dir.cross(other.z_dir).length > _SAME_PLANE:
        return False
    return abs((other.origin - one.origin).dot(one.z_dir)) <= _SAME_PLANE
