"""Carrying history-based names over to a copy of a part (RESEARCH §14).

A face name (``geometry.kernel.naming``) is made of feature ids: one in front,
others nested in the label (``"<fillet>:fillet:[\\"<box>:end\\",...]"``), and,
in a long label or a split face's piece, inside a digest (``:#<digest>``,
``/<digest>``) that nobody can read back. A copy of the part has new ids.

- The ids that can be read are rewritten by :func:`rename_topo_name`, the one
  implementation for every copy (``documents.id_remap``).
- The digests stay as they are. The copy remembers the id each feature had when
  its names were first given (``naming_ids``), and geometry computes the copy's
  digests from those ids (``geometry.kernel.face_lineage``). So a copy, or a
  copy of a copy, names its faces exactly as the original does.
"""

import json
import re
import uuid
from collections.abc import Mapping
from typing import Any, cast

from pydantic import Field

from loft_wire.twist import is_none

_UUID = re.compile(r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}")
#: A digest that covers feature ids: a shortened label, or a split piece's
#: neighbors. (``~<digest>`` covers places only.)
_ID_DIGEST = re.compile(r"(?::#|/)[0-9a-f]{32}")


def has_id_digest(name: str) -> bool:
    """Whether *name* holds a digest of other names."""
    return _ID_DIGEST.search(name) is not None


def rename_topo_name(name: str, mapping: Mapping[str, str]) -> str:
    """*name* with every id in *mapping* replaced, spelled as the kernel would
    spell it: the two names of an edge are sorted again. An id that is not in
    *mapping* stays, and so does a name that holds none that is."""
    if not any(found in mapping for found in _UUID.findall(name)):
        return name
    start = name.find("[")
    if start < 0:
        return _replace(name, mapping)
    try:
        pair, end = json.JSONDecoder().raw_decode(name, start)
    except ValueError:
        return _replace(name, mapping)
    if not isinstance(pair, list) or not all(
        isinstance(item, str) for item in cast(list[Any], pair)
    ):
        return _replace(name, mapping)
    faces = sorted(rename_topo_name(face, mapping) for face in cast(list[str], pair))
    return (
        _replace(name[:start], mapping)
        + json.dumps(faces, separators=(",", ":"))
        + rename_topo_name(name[end:], mapping)
    )


def _replace(text: str, mapping: Mapping[str, str]) -> str:
    return _UUID.sub(lambda m: mapping.get(m.group(0), m.group(0)), text)


#: A face of a part in an assembly: ``<occurrence>@<name>``.
_SCOPED = re.compile(rf"^({_UUID.pattern})@")


def rename_in_occurrences(value: Any, mappings: Mapping[str, Mapping[str, str]]) -> Any:
    """What a drawing of an assembly stores, for occurrences that show a COPY of the
    part they showed when it was picked: each face named in one of *mappings* (by
    occurrence id) has its feature ids rewritten with that occurrence's.

    An edge is named by its two faces in order, and its ``holders`` say which of the
    two they describe by its place, so they follow when the order turns."""
    if isinstance(value, list):
        items = cast(list[Any], value)
        return [rename_in_occurrences(item, mappings) for item in items]
    if not isinstance(value, dict):
        return value
    out: dict[str, Any] = {
        key: _scoped_name(item, mappings)[0]
        if key == "topo_name" and isinstance(item, str)
        else rename_in_occurrences(item, mappings)
        for key, item in cast(dict[str, Any], value).items()
    }
    name = cast(dict[str, Any], value).get("topo_name")
    if isinstance(name, str) and out.get("holders") and _scoped_name(name, mappings)[1]:
        out["holders"] = [
            {**holder, "face": 1 - holder["face"]} for holder in out["holders"]
        ]
    return out


def _scoped_name(
    name: str, mappings: Mapping[str, Mapping[str, str]]
) -> tuple[str, bool]:
    """*name* rewritten, and whether its two faces changed places."""
    if name.startswith("["):
        try:
            pair = json.loads(name)
        except ValueError:
            return name, False
        faces = [_scoped_name(str(face), mappings)[0] for face in pair]
        if faces == pair:
            return name, False
        ordered = sorted(faces)
        return json.dumps(ordered, separators=(",", ":")), ordered != faces
    scope = _SCOPED.match(name)
    mapping = mappings.get(scope.group(1)) if scope is not None else None
    if scope is None or mapping is None:
        return name, False
    return scope.group(0) + rename_topo_name(name[scope.end() :], mapping), False


NamingId = uuid.UUID | None
#: On an evaluation request's feature. Omitted while null, so a part that is not
#: a copy sends (and keys the rebuild cache by) exactly what it did before.
NAMING_ID_FIELD: Any = Field(
    default=None,
    exclude_if=is_none,
    description="The id this feature had in the part it was copied from, when "
    "its faces were first named. Digests inside face names are computed from it, "
    "so a copy's stored picks still match. Null (omitted): its own id.",
)

NamingIds = dict[uuid.UUID, uuid.UUID]
#: The same for a stored feature: what it, or each member it generated, is sent
#: with. Empty (omitted) unless the part is a copy.
NAMING_IDS_FIELD: Any = Field(
    default_factory=dict[uuid.UUID, uuid.UUID],
    exclude_if=lambda ids: not ids,
    description="`naming_id` for each evaluation entry this feature gives (its "
    "own id, or its generated members'), by that entry's id. Omitted unless the "
    "part is a copy.",
)
