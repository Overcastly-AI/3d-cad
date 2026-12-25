"""Every id a copy must carry over, in one place (DUPLICATE-NESTED-UUIDS).

A copy (a duplicate, a ``.loft`` import, a fastener swapped for another size)
gives what it copies new ids, and every reference among the copied things must
follow. :func:`remap_ids` is the only code that rewrites them.

The names a part's picks are stored by also hold ids inside digests, which
cannot be rewritten. Those keep the ids the part's features had when its faces
were first named; the copy stores which those are (:func:`naming_ids_of_copy`,
``parts.naming_ids``) and sends them with every evaluation.
"""

import uuid
from collections.abc import Iterable, Mapping
from typing import Any, cast

from loft_wire.plugins import member_id
from loft_wire.topo_names import has_id_digest, rename_topo_name

from documents import db
from documents.earlier import stored_members

#: What a person typed (and an import's STEP text): never an id, even when it
#: reads like one.
_TEXT_KEYS = frozenset(
    {
        "text",
        "prefix",
        "suffix",
        "expression",
        "expressions",
        "angle_expr",
        "count_expr",
        "spacing_expr",
        "data",
    }
)


def _is_topo_key(key: str) -> bool:
    return key == "topo_name" or key.endswith("_topo_name")


def _topo_name(name: str, mapping: Mapping[str, str], keep_digests: bool) -> str | None:
    renamed = rename_topo_name(name, mapping)
    if renamed != name and not keep_digests and has_id_digest(name):
        return None
    return renamed


def remap_ids(
    value: Any, mapping: Mapping[str, str], *, keep_digests: bool = True
) -> Any:
    """Rewrite every id of *mapping* inside a JSON params payload to its new id.

    Feature params, mate params and annotation params all reference their
    siblings by id, serialized as plain strings (``FeatureRef.feature_id``,
    ``SubshapeRef.feature_id``, ``MateFaceRef.instance_id``, …). A copy that
    kept those strings would be a document wired back into the one it was copied
    from: it would look right until the original was edited.

    Rewriting by VALUE rather than by field path is deliberate. The alternative,
    walking known ref fields, would silently stop copying correctly the day a
    new verb adds a reference field. What is not a reference is listed instead:
    text a person typed is left alone, whatever it says. Keys are remapped as
    well as values, since some payloads key maps by id. An id that is not in
    *mapping* is never touched.

    A subshape's name (``topo_name``, ``*_topo_name``) holds ids inside it
    (:func:`loft_wire.topo_names.rename_topo_name`). Its digests are right for a
    COPY, which remembers the ids they were made with. For *mapping* onto a part
    that is not a copy pass ``keep_digests=False``: a name with a digest is then
    dropped, and the pick resolves by its geometry.
    """
    if isinstance(value, str):
        return mapping.get(value, value)
    if isinstance(value, list):
        return [
            remap_ids(item, mapping, keep_digests=keep_digests)
            for item in cast(list[Any], value)
        ]
    if not isinstance(value, dict):
        return value
    entries = cast(dict[str, Any], value)
    out: dict[str, Any] = {}
    for key, item in entries.items():
        if key in _TEXT_KEYS:
            out[key] = item
        elif isinstance(item, str) and _is_topo_key(key):
            out[key] = _topo_name(item, mapping, keep_digests)
        elif key == "name" and isinstance(item, str):
            # A generated member's name may hold an id as one segment
            # (``opening/<door-id>/0``); any other name is the user's.
            member = "role" in entries and "index" in entries
            out[key] = remap_member_name(item, mapping) if member else item
        elif key == "inputs" and isinstance(item, dict):
            # A plugin's text inputs sit beside the features it picks.
            out[key] = {
                name: given
                if isinstance(given, str)
                else remap_ids(given, mapping, keep_digests=keep_digests)
                for name, given in cast(dict[str, Any], item).items()
            }
        else:
            out[mapping.get(key, key)] = remap_ids(
                item, mapping, keep_digests=keep_digests
            )
    return out


def remap_member_name(name: str, mapping: Mapping[str, str]) -> str:
    """A member's name on a copy that re-mints ids: every segment that is an
    old id becomes its new one (a 1.1.0 wall names an opening's members
    after the opening, ``opening/<door-id>/0``), so the copy's names are the
    ones its own re-expansion gives (WALL-MEMBER-RENUMBER)."""
    return "/".join(mapping.get(segment, segment) for segment in name.split("/"))


def member_id_mapping(
    features: Iterable[tuple[uuid.UUID, str, Mapping[str, Any]]],
    mapping: Mapping[str, str],
) -> dict[str, str]:
    """old member id -> new member id, for a copy or import that re-mints the
    ids in *mapping*: a member's id derives from its custom feature's, and a
    reference to a generated member must follow it. *features* is
    ``(id, type, params)`` per stored feature."""
    out: dict[str, str] = {}
    for old, kind, params in features:
        new = mapping.get(str(old))
        if kind != "custom" or new is None:
            continue
        for member in stored_members(params):
            role, index = str(member["role"]), int(member["index"])
            name = member.get("name")
            out[str(member["id"])] = str(
                member_id(
                    uuid.UUID(new),
                    role,
                    index,
                    None if name is None else remap_member_name(str(name), mapping),
                )
            )
    return out


def entry_ids(features: Iterable[tuple[uuid.UUID, str, Mapping[str, Any]]]) -> set[str]:
    """The id of every feature, and of every member it generated. *features* is
    ``(id, type, params)`` per stored feature."""
    out: set[str] = set()
    for feature_id, kind, params in features:
        out.add(str(feature_id))
        if kind == "custom":
            out.update(str(member["id"]) for member in stored_members(params))
    return out


def naming_ids_of_copy(
    source: Mapping[str, str] | None, mapping: Mapping[str, str], ids: Iterable[str]
) -> dict[str, str]:
    """``parts.naming_ids`` for a copy of a part whose own is *source*: for the
    copy of each of the source's entries *ids*, the id its faces were first
    named with. A copy of a copy thus still names the first original's."""
    first = source or {}
    return {
        mapping.get(old, old): first.get(old, old)
        for old in sorted(ids)
        if old in first or mapping.get(old, old) != old
    }


def naming_ids_of(part: db.Part, feature: db.Feature) -> dict[uuid.UUID, uuid.UUID]:
    """:func:`naming_id` for every entry stored *feature* gives, for a client
    that composes its own evaluation request."""
    if not part.naming_ids:
        return {}
    found = {
        uuid.UUID(entry): naming_id(part, uuid.UUID(entry))
        for entry in sorted(entry_ids([(feature.id, feature.type, feature.params)]))
    }
    return {entry: first for entry, first in found.items() if first is not None}


def naming_id(part: db.Part, entry_id: uuid.UUID) -> uuid.UUID | None:
    """What *part* sends as ``naming_id`` for one evaluation entry."""
    found = (part.naming_ids or {}).get(str(entry_id))
    return None if found is None else uuid.UUID(found)
