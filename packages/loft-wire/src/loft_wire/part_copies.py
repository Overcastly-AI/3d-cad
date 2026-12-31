"""Which parts are copies of which, so that a reference picked on one still finds
the same face on the other (docs/design/one-file).

"Make a copy here" gives a design its own copy of a linked part, and the design's
components show the copy from then on. Whatever ELSE names a face of such a
component was picked on the original and names it by the original's feature ids: a
sketch that follows its edge, a drawing of the design, a joint of an assembly the
design is placed in. None of that is rewritten, because an undo puts the original
back. Instead the copy remembers the original's ids, and an evaluation reads every
name of an occurrence with the ids of the part the occurrence SHOWS
(:func:`onto_shown`): the original's as the copy's, and after an undo the copy's as
the original's.

Ids are unique across documents, so an id that belongs to neither is left alone.
"""

import uuid
from collections.abc import Iterable, Mapping, Sequence
from typing import Any, cast

from pydantic import BaseModel, Field

from loft_wire.topo_names import rename_topo_name

#: At most this many in one request (a work bound).
MAX_PART_COPIES = 2000


class CopySource(BaseModel):
    """A part this one was copied from, itself or through other copies."""

    part_id: uuid.UUID
    ids: dict[str, str] = Field(
        description="That part's feature (or generated member) id -> this part's"
    )


class PartCopy(BaseModel):
    """A part made by copying another into a design, and what it was copied from."""

    part_id: uuid.UUID
    sources: list[CopySource]


class PartFamily:
    """The parts a request says are copies of one another."""

    def __init__(self, copies: Iterable[PartCopy]) -> None:
        self._beside: dict[uuid.UUID, list[tuple[uuid.UUID, Mapping[str, str]]]] = {}
        self._ids: dict[uuid.UUID, dict[str, str]] = {}
        self._members: dict[uuid.UUID, set[uuid.UUID]] = {}
        for copy in copies:
            for source in copy.sources:
                back = {own: theirs for theirs, own in source.ids.items()}
                self._beside.setdefault(copy.part_id, []).append((source.part_id, back))
                self._beside.setdefault(source.part_id, []).append(
                    (copy.part_id, source.ids)
                )

    def __bool__(self) -> bool:
        return bool(self._beside)

    def _walk(self, part_id: uuid.UUID) -> None:
        ids: dict[str, str] = {}
        to_own: dict[uuid.UUID, Mapping[str, str] | None] = {part_id: None}
        queue = [part_id]
        for at in queue:
            onward = to_own[at]
            for other, from_here in self._beside.get(at, []):
                if other in to_own:
                    continue
                # `from_here` is id at `at` -> id at `other`.
                theirs = {
                    there: here if onward is None else onward[here]
                    for here, there in from_here.items()
                    if onward is None or here in onward
                }
                to_own[other] = theirs
                queue.append(other)
                ids |= theirs
        self._ids[part_id] = ids
        self._members[part_id] = set(to_own)

    def ids_of(self, part_id: uuid.UUID) -> Mapping[str, str]:
        """Every id of its relatives -> *part_id*'s own; empty when it has none."""
        if part_id not in self._beside:
            return {}
        if part_id not in self._ids:
            self._walk(part_id)
        return self._ids[part_id]

    def related(self, part_id: uuid.UUID, other: uuid.UUID) -> bool:
        """Whether one is a copy of the other, or both of the same part."""
        if part_id == other:
            return True
        if part_id not in self._beside:
            return False
        self.ids_of(part_id)
        return other in self._members[part_id]

    def ids_by_occurrence(
        self, shown: Iterable[tuple[uuid.UUID, uuid.UUID | None]]
    ) -> dict[str, Mapping[str, str]]:
        """:meth:`ids_of` for each ``(occurrence, the part it shows)`` with any."""
        return {
            str(occurrence): ids
            for occurrence, part_id in shown
            if part_id is not None and (ids := self.ids_of(part_id))
        }


def renamed(value: Any, ids: Mapping[str, str]) -> Any:
    """JSON *value*, every id and every face name in it given with *ids*."""
    if isinstance(value, str):
        return ids.get(value, value)
    if isinstance(value, list):
        return [renamed(item, ids) for item in cast(list[Any], value)]
    if not isinstance(value, dict):
        return value
    return {
        key: rename_topo_name(item, ids)
        if isinstance(item, str) and (key == "topo_name" or key.endswith("_topo_name"))
        else renamed(item, ids)
        for key, item in cast(dict[str, Any], value).items()
    }


def onto_shown(value: Any, ids: Mapping[str, Mapping[str, str]]) -> Any:
    """JSON *value* (a joint, a pattern, a mirror) with what it says of each
    occurrence in *ids* renamed with that occurrence's: every reference to a face or
    an edge names its occurrence beside it, as ``instance_id``."""
    if isinstance(value, list):
        return [onto_shown(item, ids) for item in cast(list[Any], value)]
    if not isinstance(value, dict):
        return value
    entries = cast(dict[str, Any], value)
    own = ids.get(str(entries.get("instance_id")))
    if own is not None:
        return renamed(entries, own)
    return {key: onto_shown(item, ids) for key, item in entries.items()}


def models_onto_shown[M: BaseModel](
    models: Sequence[M], ids: Mapping[str, Mapping[str, str]]
) -> list[M]:
    """:func:`onto_shown` for models; one with nothing to rename is the same object."""
    out: list[M] = []
    for model in models:
        stored = model.model_dump(mode="json")
        now = onto_shown(stored, ids)
        out.append(model if now == stored else type(model).model_validate(now))
    return out
