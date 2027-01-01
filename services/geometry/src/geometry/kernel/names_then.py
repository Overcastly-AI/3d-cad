"""Reading a stored reference by the names its part had when it was stored.

Sweeps, twists and trimmed extrudes named nothing at first. A reference stored then
calls a face of one by its surface, by nothing, or by the name of the face it was
joined to, and no rule on today's names tells which. So both sets of names are carried
(:attr:`geometry.kernel.naming.BodyNames.earlier`), and there is ONE rule, for every
pick, joint, dimension and section edge (:func:`read_by_either`): a reference today's
names do not find exactly as it was stored is read once more, by the earlier names and
by the very same matcher. Colors have a rule of their own (:mod:`geometry.appearance`).

Only a reference those names could have written is read so. A name only today's hold
says which face was picked; when that face is gone, the answer is that it is gone.
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable, Iterable, Sequence
from functools import lru_cache
from typing import cast

from loft_wire.features import EdgeSignature

from geometry.kernel.face_lineage import spelled_out

_SETTLED = ("aliases", "regions", "former", "parts")


class FaceNamesNow(list[str | None]):
    """A body's face names, with the ``earlier`` ones in the same order, and the ids of
    the features that are ``nameless`` in those."""

    def __init__(
        self,
        now: Iterable[str | None],
        earlier: Sequence[str | None],
        nameless: frozenset[str],
    ) -> None:
        super().__init__(now)
        self.earlier = list(earlier)
        self.nameless = nameless


def both_names(
    now: list[str | None], earlier: Sequence[str | None], nameless: frozenset[str]
) -> list[str | None]:
    """*now*, carrying *earlier* when they differ."""
    alike = all(
        a is b or (a == b and all(_told(a, f) == _told(b, f) for f in _SETTLED))
        for a, b in zip(now, earlier, strict=True)
    )
    return now if alike else FaceNamesNow(now, earlier, nameless)


def _told(name: str | None, field: str) -> object:
    return getattr(name, field, None) or None


def nameless_then(names: Sequence[str | None] | None) -> frozenset[str]:
    """The ids of the features the earlier names of *names* leave nameless."""
    return names.nameless if isinstance(names, FaceNamesNow) else frozenset()


def names_any(name: str, ids: frozenset[str]) -> bool:
    """Whether *name* is, or is made from, the name of a face one of *ids* made: a
    feature's id, or the whole name of one of its faces."""
    if not ids:
        return False
    text = " ".join((name, *spelled_out(name).values()))
    return _any_of(ids).search(text) is not None


@lru_cache(maxsize=64)
def _any_of(ids: frozenset[str]) -> re.Pattern[str]:
    """One of *ids*, and not the start of a longer one (``e1`` in ``e12``)."""
    every = "|".join(re.escape(one) for one in sorted(ids))
    return re.compile(f"(?:{every})(?![\\w-])")


def earlier_names(names: Sequence[str | None] | None) -> list[str | None] | None:
    """The earlier names :func:`both_names` gave *names*, or ``None``."""
    return names.earlier if isinstance(names, FaceNamesNow) else None


def stored_pair(name: str | None) -> tuple[str, str] | None:
    """The two face names an edge name pairs, or ``None`` when it pairs none."""
    if name is None:
        return None
    try:
        pair = cast("object", json.loads(name))
    except ValueError:
        return None
    if not isinstance(pair, list):
        return None
    names = [n for n in cast("list[object]", pair) if isinstance(n, str)]
    return (
        (names[0], names[1])
        if len(names) == len(cast("list[object]", pair)) == 2
        else None
    )


def edge_face_names(target: EdgeSignature) -> list[str | None]:
    """Every face name the stored edge *target* goes by."""
    beside = [face.topo_name for face in target.adjacent_faces or ()]
    return [*(stored_pair(target.topo_name) or ()), *beside]


def could_have_written(ids: frozenset[str], stored: Iterable[str | None]) -> bool:
    """Whether a reference that calls its faces *stored* can be from before the
    features *ids* named any.

    Asked of the whole feature, though *ids* may tell only some of its faces: which of
    them were nameless follows the part (:func:`~geometry.features.sweep_names
    .trimmed_once_nameless`). A name of a face that is square today, or gone, may be
    from a day when it was not, and the earlier names would give it to a sibling.
    """
    features = frozenset(one.split(":", 1)[0] for one in ids)
    return not any(name is not None and names_any(name, features) for name in stored)


#: The tier of a resolver that raised because several things answer.
SEVERAL = "several"


def read_by_either[Found, Tier: str](
    names: Sequence[str | None] | None,
    stored: Iterable[str | None],
    read: Callable[[Sequence[str | None] | None], tuple[list[Found], Tier]],
) -> tuple[list[Found], Tier]:
    """What *read*, a matcher given the face names, finds for a reference that calls
    its faces *stored*: the one rule of this module."""
    earlier = earlier_names(names)
    if earlier is None or not could_have_written(nameless_then(names), stored):
        return read(names)
    return either_of(read(names), lambda: read(earlier))


def either_of[Found, Tier: str](
    found: tuple[list[Found], Tier], earlier: Callable[[], tuple[list[Found], Tier]]
) -> tuple[list[Found], Tier]:
    """The choice of :func:`read_by_either`. *found*, by today's names, stands where it
    is exact. Otherwise the part was edited, and the reference reads as it did before
    these names came: the *earlier* answer, several included. Only where that is
    nothing does today's stand, for a face that
    had no name then."""
    if len(found[0]) == 1 and found[1] == "exact":
        return found
    was = earlier()
    return was if was[0] or was[1] == SEVERAL else found


def resolve_by_either[Found](
    names: Sequence[str | None] | None,
    stored: Iterable[str | None],
    resolve: Callable[[Sequence[str | None] | None], tuple[Found, bool]],
    gone: type[Exception],
    several: type[Exception],
) -> Found:
    """:func:`read_by_either` for a resolver that raises *gone* or *several*, and says
    with its answer whether that is exact."""
    earlier = earlier_names(names)
    if earlier is None or not could_have_written(nameless_then(names), stored):
        return resolve(names)[0]
    return either_raised(
        lambda: resolve(names), lambda: resolve(earlier), gone, several
    )


def either_raised[Found](
    now: Callable[[], tuple[Found, bool]],
    earlier: Callable[[], tuple[Found, bool]],
    gone: type[Exception],
    several: type[Exception],
) -> Found:
    """:func:`either_of` for two resolvers that raise. What is raised is why the
    answer that counts is none."""
    raised: list[Exception] = []

    def read(resolve: Callable[[], tuple[Found, bool]]) -> tuple[list[Found], str]:
        try:
            answer, exact = resolve()
        except (gone, several) as exc:
            raised.append(exc)
            return [], SEVERAL if isinstance(exc, several) else "durable"
        return [answer], "exact" if exact else "durable"

    found, tier = either_of(read(now), lambda: read(earlier))
    if not found:
        ours = [exc for exc in raised if isinstance(exc, several)]
        raise (ours if tier == SEVERAL and ours else raised)[0]
    return found[0]
