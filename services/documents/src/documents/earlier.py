"""The features before a custom feature, as its plugin reads them
(RESEARCH §23), loaded lazily (PLUGIN-UPDATE-OFFLOOP).

Every expansion, dry run and warning hands its plugin the features before
it. Validating each of them (a deck's 95 members cost about 2 ms) once per
feature made an Update all quadratic in the tree: 1 486 loads for 15 decks.
:class:`Earlier` loads a row only when the plugin reads one of its keys, and
:func:`load_inputs` loads a custom row without the expansion that hosting,
picking and references never read.
"""

import uuid
from collections.abc import Iterator, Mapping, Sequence
from typing import Any, cast

from loft_wire.expr import Quantity
from loft_wire.feature_resolve import resolve_dimensions
from loft_wire.features import AuthoredEnvelope, CustomFeature

from documents import db
from documents.feature_expressions import load_feature


def stored_members(params: Mapping[str, Any]) -> list[dict[str, Any]]:
    """A custom row's stored expansion, as raw JSON (no validation)."""
    members = params.get("expansion")
    return cast(list[dict[str, Any]], members) if isinstance(members, list) else []


def load_inputs(row: db.Feature) -> AuthoredEnvelope:
    """``load_feature(row)[0]`` without a custom row's stored expansion: its
    pin, inputs and formulas, which is all that hosting, picking and its
    references read (:func:`documents.custom_features.custom_references`).
    A deck's 95 members are nearly all the cost of loading it, and an Update
    all loads every row once per feature it updates (PLUGIN-UPDATE-OFFLOOP)."""
    params = row.params
    if row.type != "custom" or "expansion" not in params:
        return load_feature(row)[0]
    bare = db.Feature(
        type=row.type,
        param_version=row.param_version,
        params={key: value for key, value in params.items() if key != "expansion"},
        suppressed=row.suppressed,
        expressions=row.expressions,
    )
    return load_feature(bare)[0]


class Earlier(Mapping[uuid.UUID, AuthoredEnvelope]):
    """Every row's envelope by id, and every stored member's by member id,
    each row loaded only when one of its keys is read (PLUGIN-UPDATE-OFFLOOP).

    The keys and their order are the eager dict's: each row's id, then its
    members' ids as stored. A deck reads nothing before it and a roof only
    the walls it picks, where loading every earlier row (a deck's 95 members
    each) once per feature made an Update all quadratic in the tree. A row
    is loaded at most once per mapping, as the eager dict loaded it."""

    def __init__(
        self,
        rows: Sequence[db.Feature],
        overrides: Mapping[uuid.UUID, AuthoredEnvelope],
        parameters: Mapping[str, Quantity],
    ) -> None:
        self._rows = {row.id: row for row in rows}
        self._overrides = overrides
        self._parameters = parameters
        self._loaded: dict[uuid.UUID, AuthoredEnvelope] = {}
        #: Each key -> the row it is read from, in the eager dict's order.
        self._owner: dict[uuid.UUID, uuid.UUID] = {}
        for row in rows:
            self._owner[row.id] = row.id
            for member in self._member_ids(row):
                self._owner[member] = row.id

    def _member_ids(self, row: db.Feature) -> list[uuid.UUID]:
        """*row*'s member ids, read from its stored JSON without validating
        it; an override, or stored ids that do not read so, is loaded now
        (raising as the eager read did)."""
        if row.id not in self._overrides and row.type == "custom":
            try:
                return [uuid.UUID(str(m["id"])) for m in stored_members(row.params)]
            except (KeyError, TypeError, ValueError, AttributeError):
                pass
        elif row.id not in self._overrides:
            return []
        return self._load(row.id)

    def _load(self, row_id: uuid.UUID) -> list[uuid.UUID]:
        """Load *row_id* (its override, or its stored row) and its members;
        the members' ids."""
        envelope = self._overrides.get(row_id) or load_feature(self._rows[row_id])[0]
        self._loaded[row_id] = as_plugins_see(envelope, self._parameters)
        members: list[uuid.UUID] = []
        if isinstance(envelope, CustomFeature):
            for member in envelope.params.expansion or []:
                self._loaded[member.id] = member.feature
                members.append(member.id)
        return members

    def __getitem__(self, key: uuid.UUID) -> AuthoredEnvelope:
        if key not in self._loaded:
            self._load(self._owner[key])
        return self._loaded[key]

    def __contains__(self, key: object) -> bool:
        return key in self._owner

    def __iter__(self) -> Iterator[uuid.UUID]:
        return iter(self._owner)

    def __len__(self) -> int:
        return len(self._owner)


def earlier_from_rows(
    rows: Sequence[db.Feature],
    overrides: Mapping[uuid.UUID, AuthoredEnvelope] | None = None,
    parameters: Mapping[str, Quantity] | None = None,
) -> Mapping[uuid.UUID, AuthoredEnvelope]:
    """Every row's envelope by id, and every stored member's by member id,
    loaded as read (:class:`Earlier`). *overrides* replaces a row's stored
    envelope (a write not yet stored). A sketch is handed over with its
    dimension formulas resolved against *parameters* (:func:`as_plugins_see`)."""
    return Earlier(rows, overrides or {}, parameters or {})


def as_plugins_see(
    envelope: AuthoredEnvelope, parameters: Mapping[str, Quantity]
) -> AuthoredEnvelope:
    """What a later custom feature reads of *envelope*: a sketch with every
    driving dimension's formula evaluated (``336 in``, a parameter ``L``),
    as geometry solves it, so an outline's walls, floor and roof follow the
    sketch the user sees (BUILDING-OUTLINE). Everything else as stored."""
    return resolve_dimensions(envelope, parameters)


__all__ = [
    "Earlier",
    "as_plugins_see",
    "earlier_from_rows",
    "load_inputs",
    "stored_members",
]
