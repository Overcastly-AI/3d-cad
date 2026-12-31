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
from typing import Any, NamedTuple, cast

from loft_wire.face_appearances import remap_face_appearances
from loft_wire.plugins import member_id
from loft_wire.topo_names import has_id_digest, rename_topo_name

from documents import db
from documents.earlier import stored_members

#: What a person typed (and an import's STEP text): never an id, even when it
#: reads like one.
_TEXT_KEYS = frozenset(
    {
        "text",
        "source_text",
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


class Overrides(NamedTuple):
    """The columns of a part that are stored by body id."""

    materials: dict[str, Any] | None
    body_names: list[dict[str, Any]] | None
    appearances: list[dict[str, Any]] | None
    face_appearances: list[dict[str, Any]] | None


class Elsewhere(NamedTuple):
    """Occurrences inside a linked sub-assembly, which a copy shows as they were:
    what is said of one of them is rewritten with *mapping* instead, which leaves
    the ids of the copied parts out."""

    occurrences: frozenset[str]
    mapping: Mapping[str, str]

    def is_about(self, entries: Mapping[str, Any]) -> bool:
        """Whether a link or a joint's end names one of them."""
        return any(
            isinstance(named := entries.get(key), str) and named in self.occurrences
            for key in ("occurrence_id", "instance_id")
        )


def _is_topo_key(key: str) -> bool:
    return key == "topo_name" or key.endswith("_topo_name")


def _topo_name(name: str, mapping: Mapping[str, str], keep_digests: bool) -> str | None:
    renamed = rename_topo_name(name, mapping)
    if renamed != name and not keep_digests and has_id_digest(name):
        return None
    return renamed


def remap_ids(
    value: Any,
    mapping: Mapping[str, str],
    *,
    keep_digests: bool = True,
    elsewhere: Elsewhere | None = None,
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

    What names an occurrence of *elsewhere* is rewritten with its mapping.
    """
    if isinstance(value, str):
        return mapping.get(value, value)
    if isinstance(value, list):
        return [
            remap_ids(item, mapping, keep_digests=keep_digests, elsewhere=elsewhere)
            for item in cast(list[Any], value)
        ]
    if not isinstance(value, dict):
        return value
    entries = cast(dict[str, Any], value)
    if elsewhere is not None and elsewhere.is_about(entries):
        return remap_ids(value, elsewhere.mapping, keep_digests=keep_digests)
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
                else remap_ids(
                    given, mapping, keep_digests=keep_digests, elsewhere=elsewhere
                )
                for name, given in cast(dict[str, Any], item).items()
            }
        else:
            out[mapping.get(key, key)] = remap_ids(
                item, mapping, keep_digests=keep_digests, elsewhere=elsewhere
            )
    return out


def remap_materials(
    stored: Mapping[str, Any] | None, mapping: Mapping[str, str]
) -> dict[str, Any] | None:
    """A part's materials for a copy of it. Only the ids of its BODIES follow: a
    material's own id is nobody's in the tree, even when a feature has the same."""
    if stored is None:
        return None
    bodies = cast(list[dict[str, Any]], stored.get("bodies") or [])
    return {
        **stored,
        "bodies": [
            {
                **body,
                "base_feature_id": mapping.get(
                    str(body["base_feature_id"]), body["base_feature_id"]
                ),
            }
            for body in bodies
        ],
    }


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


# --- what is stored by a body's id, while the body is away (COPY-DORMANT-MEMBERS) -----
#
# A material, name or color set on a generated member stays stored when the plugin
# stops making that member (a stud, after the wall was shortened), and applies again
# when it is back. Nobody can tell from such an id which member it was, so a copy
# cannot give it the copy's id. It keeps the id the member had FIRST instead, and
# takes the copy's when the member is made again.


def _first_member_ids(
    part: db.Part, features: Iterable[tuple[uuid.UUID, str, Mapping[str, Any]]]
) -> dict[str, str]:
    """For every member the tree holds, of a custom feature that was copied:
    member id -> the id the same member had first."""
    first = part.naming_ids or {}
    out: dict[str, str] = {}
    for feature_id, kind, params in features:
        origin = first.get(str(feature_id))
        if kind != "custom" or origin is None:
            continue
        for member in stored_members(params):
            own = str(member["id"])
            name = member.get("name")
            out[own] = first.get(own) or str(
                member_id(
                    uuid.UUID(origin),
                    str(member["role"]),
                    int(member["index"]),
                    None if name is None else remap_member_name(str(name), first),
                )
            )
    return out


def _rekey(
    entries: list[dict[str, Any]] | None, mapping: Mapping[str, str]
) -> list[dict[str, Any]] | None:
    """Per-body *entries* with their body ids put through *mapping*; an entry
    whose new id has one already is left as it is."""
    taken = {str(entry["base_feature_id"]) for entry in entries or []}
    out: list[dict[str, Any]] = []
    for entry in entries or []:
        new = mapping.get(str(entry["base_feature_id"]))
        if new is not None and new not in taken:
            taken.add(new)
            entry = {**entry, "base_feature_id": new}
        out.append(entry)
    return out or None


def rekey_overrides(part: db.Part, mapping: dict[str, str]) -> Overrides:
    """What *part* stores by body id, with the ids of *mapping* replaced."""
    materials = part.materials
    if materials and mapping:
        materials = {
            **materials,
            "bodies": _rekey(materials.get("bodies"), mapping) or [],
        }
    faces = remap_face_appearances(part.face_appearances, mapping) or []
    keys = {(face["base_feature_id"], face["topo_name"]) for face in faces}
    return Overrides(
        materials=materials,
        body_names=_rekey(part.body_names, mapping),
        appearances=_rekey(part.appearances, mapping),
        face_appearances=(faces if len(keys) == len(faces) else part.face_appearances)
        or None,
    )


def portable_overrides(part: db.Part, held: Iterable[str]) -> Overrides:
    """What *part* stores by body id, for a copy: an entry for a member that is
    away (not among *held*, the ids its tree holds) goes by its first id."""
    present = set(held)
    away = {
        own: first
        for own, first in (part.naming_ids or {}).items()
        if own not in present
    }
    return rekey_overrides(part, away)


def welcome_members(
    part: db.Part, features: Iterable[tuple[uuid.UUID, str, Mapping[str, Any]]]
) -> None:
    """On a copy, give each member its tree holds what was stored for it while it
    was away, and record the id its faces were first named with."""
    if not part.naming_ids:
        return
    first = _first_member_ids(part, features)
    if not first.keys() <= part.naming_ids.keys():
        part.naming_ids = {**part.naming_ids, **first}
    found = rekey_overrides(part, {old: own for own, old in first.items()})
    for column, value in found._asdict().items():
        if value != getattr(part, column):
            setattr(part, column, value)
