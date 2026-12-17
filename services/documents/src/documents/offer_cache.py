"""The dry runs behind each ``plugin_update`` offer, cached by tree
(OPENING-UPDATE, PLUGIN-UPDATE-OFFLOOP).

What each out-of-date row's update would do, by (part, tree version, row):
a dry run re-expands the row and its host, so the tree's every read does not
repeat it. Every write bumps the tree version, so an entry can never outlive
the tree it was read from, provided only COMMITTED trees are cached: a write
that builds its response before its commit reads its offers inside
:func:`staged_effects`, and :func:`publish_effects` shares them only once
the commit succeeds (a failed commit's tree version is the next write's).

Read and written from the expansion lane's threads
(:mod:`documents.expansion`), under the lock.
"""

import contextvars
import threading
import uuid
from collections import OrderedDict
from collections.abc import Callable, Generator, Mapping
from contextlib import contextmanager
from typing import cast

type EffectKey = tuple[uuid.UUID, int, uuid.UUID]

_EFFECTS: OrderedDict[EffectKey, object] = OrderedDict()
_EFFECTS_MAX = 2048
_EFFECTS_LOCK = threading.Lock()
_STAGED: contextvars.ContextVar[dict[EffectKey, object] | None] = (
    contextvars.ContextVar("documents_staged_effects", default=None)
)


def cached_effect[T](key: EffectKey, compute: Callable[[], T]) -> T:
    """The effect cached under *key*, computed (outside the lock) on a miss."""
    staged = _STAGED.get()
    if staged is not None:
        if key not in staged:
            staged[key] = compute()
        return cast(T, staged[key])
    with _EFFECTS_LOCK:
        if key in _EFFECTS:
            _EFFECTS.move_to_end(key)
            return cast(T, _EFFECTS[key])
    effect = compute()
    publish_effects({key: effect})
    return effect


@contextmanager
def staged_effects() -> Generator[dict[EffectKey, object]]:
    """Within it, dry runs are read and kept in the returned dict, not in
    the shared cache; :func:`publish_effects` it after the commit."""
    staged: dict[EffectKey, object] = {}
    token = _STAGED.set(staged)
    try:
        yield staged
    finally:
        _STAGED.reset(token)


def publish_effects(staged: Mapping[EffectKey, object]) -> None:
    """Share the dry runs of a committed tree (:func:`staged_effects`)."""
    with _EFFECTS_LOCK:
        _EFFECTS.update(staged)
        while len(_EFFECTS) > _EFFECTS_MAX:
            _EFFECTS.popitem(last=False)


def shared_keys() -> list[EffectKey]:
    """Every key in the shared cache (for tests)."""
    with _EFFECTS_LOCK:
        return list(_EFFECTS)


__all__ = [
    "EffectKey",
    "cached_effect",
    "publish_effects",
    "shared_keys",
    "staged_effects",
]
