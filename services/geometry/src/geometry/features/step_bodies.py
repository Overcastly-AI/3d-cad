"""The bodies of a part before one step and after it (:mod:`geometry.step_shapes`).

The step is replayed from the longest ladder rung before it, up to seven features
back, exactly as an evaluation replays them. What differs is the claim: this is
never live work. It only borrows from the rebuild cache, it stores rungs as a guess
does, and it stops between features as soon as it is told to.

The state it ends with is kept, one per process, because a pointer moves along the
strip in build order: the step after this one then costs one feature, not a replay.
A stopped replay is kept the same way and goes on from there.
"""

# pyright: reportPrivateUsage=false

import threading
import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Literal, cast

from loft_wire.features import EvaluateTreeRequest, FeatureResult

from geometry.features.dispatch import BODY_AFFECTING_TYPES
from geometry.features.state import EvaluationState
from geometry.features.tree import (
    _REBUILD_CACHE,
    _Checkpoint,
    _dispatch_prefix,
    _Ladder,
    _tool_scope_ids,
)
from geometry.kernel.step_pieces import SavedBodies, StepBodies
from geometry.kernel.stitch import short_path
from geometry.kernel.types import BodyShape
from geometry.rebuild_cache import prefix_keys

type StepStatus = Literal["ok", "error", "skipped", "suppressed"]


@dataclass(frozen=True)
class ReplayedStep:
    """One step as it built."""

    status: StepStatus
    bodies: StepBodies
    #: Whether the same request always gives this: not after a time limit.
    repeats: bool


@dataclass
class _Held:
    """The state after *length* features of the tree with key *key*."""

    key: str
    length: int
    checkpoint: _Checkpoint


class _Slot:
    held: _Held | None = None


_LOCK = threading.Lock()


def forget_replay() -> None:
    """Drop the kept state (a test that wants a cold start)."""
    with _LOCK:
        _Slot.held = None


def _keep(held: _Held) -> None:
    with _LOCK:
        _Slot.held = held


def _resume(keys: Sequence[str], start: int) -> _Held | None:
    """The longest state at or before *start*: the kept one, whose owner the caller
    becomes, or a fork of a rung."""
    with _LOCK:
        held, _Slot.held = _Slot.held, None
    if held is not None and (held.length > start or keys[held.length] != held.key):
        held = None
    rung = _REBUILD_CACHE.borrow(
        keys[: start + 1], above=0 if held is None else held.length
    )
    if rung is None:
        return held
    return _Held(keys[rung.prefix_length], rung.prefix_length, rung.checkpoint)


def replay_step(
    request: EvaluateTreeRequest, start: int, end: int, *, stop: Callable[[], bool]
) -> ReplayedStep | None:
    """Entries *start* to *end* of *request* as one step, or ``None`` once *stop*."""
    # A stitch that turns out wrong is remembered, and the next try takes the long way.
    for _ in range(2):
        replayed, stopped = _replay(request, start, end, stop)
        if replayed is not None or stopped:
            return replayed
    raise RuntimeError("the step could not be replayed")


def _replay(
    request: EvaluateTreeRequest, start: int, end: int, stop: Callable[[], bool]
) -> tuple[ReplayedStep | None, bool]:
    """``(what was built, whether it was stopped)``; neither when the short path
    broke."""
    scope = _tool_scope_ids(request)
    keys, long_way = _REBUILD_CACHE.lineage(prefix_keys(request, capture_scope=scope))
    # The bodies after the last feature built. After every eighth the state becomes a
    # copy, in which a body the step left alone is no longer the same object.
    built: dict[uuid.UUID, BodyShape] = {}

    def seen(now: EvaluationState) -> None:
        built.clear()
        built.update(now.bodies)

    ladder = _Ladder(keys, speculative=True, borrow=True, seen=seen)
    resumed = _resume(keys, start)
    if resumed is None:
        state = EvaluationState(
            linear_deflection=request.linear_deflection, tool_scope_ids=scope
        )
        results: list[FeatureResult] = []
        suppressed: set[uuid.UUID] = set()
        last_good: uuid.UUID | None = None
        at = 0
    else:
        checkpoint = resumed.checkpoint
        state, results = checkpoint.state, list(checkpoint.results)
        suppressed = set(checkpoint.suppressed_ids)
        last_good, at = checkpoint.last_good_feature_id, resumed.length

    with short_path(allowed=not long_way) as path:

        def build(to: int) -> bool:
            """Up to *to*; false when stopped or broken before it."""
            nonlocal at, last_good
            done = _dispatch_prefix(
                request.features[:to],
                state,
                results,
                suppressed,
                last_good,
                start=at,
                ladder=ladder,
                stop=stop,
            )
            at, last_good = done.position, done.last_good_feature_id
            return at == to and not path.broken

        def keep() -> None:
            if not path.broken and not state.failure_may_not_repeat and at > 0:
                _keep(
                    _Held(
                        keys[at],
                        at,
                        _Checkpoint(
                            state, results, last_good, frozenset(suppressed), None
                        ),
                    )
                )

        if not build(start):
            keep()
            return None, not path.broken
        # As bytes, and now: the step may rewrite these bodies in place.
        before = SavedBodies.of(list(state.bodies.values()))
        bodies_before = dict(state.bodies)
        if not build(end):
            keep()
            return None, not path.broken
        if not state.short_path_holds():
            _REBUILD_CACHE.remember_long_way(keys[end])
            return None, False
        status = _status(results[start:end])
        changed = status == "ok" and any(
            item.feature.type in BODY_AFFECTING_TYPES
            for item in request.features[start:end]
        )
        bodies = (
            _around(before, bodies_before, built)
            if changed
            else StepBodies(before=before, after=None)
        )
        repeats = not state.failure_may_not_repeat
        keep()
        return ReplayedStep(status, bodies, repeats), False


def _status(results: Sequence[FeatureResult]) -> StepStatus:
    """One status for the entries of a step: the worst of them."""
    met = {result.status for result in results}
    if "error" in met:
        return "error"
    if "skipped" in met:
        return "skipped"
    return "suppressed" if met == {"suppressed"} else "ok"


def _around(
    before: SavedBodies,
    old: dict[uuid.UUID, BodyShape],
    new: dict[uuid.UUID, BodyShape],
) -> StepBodies:
    alike = {key for key, body in new.items() if key in old and _same(old[key], body)}
    return StepBodies(
        before=before,
        after=SavedBodies.of(list(new.values())),
        touched_before=tuple(i for i, key in enumerate(old) if key not in alike),
        touched_after=tuple(i for i, key in enumerate(new) if key not in alike),
    )


def _same(old: BodyShape, new: BodyShape) -> bool:
    return cast(bool, old.wrapped.IsSame(new.wrapped))  # pyright: ignore[reportUnknownMemberType]
