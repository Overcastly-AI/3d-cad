"""Face appearances (APPEARANCE-PER-FACE): the colour of single faces.

A machined face, a sealing face, a painted panel. As in Fusion 360 and
SolidWorks, a face's colour overrides its body's, and clearing it shows the
body's again.

- A face is stored by its persistent name, the name a feature's own face
  reference stores (``geometry.kernel.naming``), and the body that name was given
  on: a cut through two bodies names a face of each alike. So the colour follows
  the face through edits. The name can hold digests of other names, ids and all;
  :attr:`FaceAppearance.digests` says what each stands for, so that a copy of
  the part, whose features have new ids, can rename those too.
- Geometry alone decides which faces an entry colours
  (:mod:`geometry.appearance`). An entry whose face is gone, or that several
  unrelated faces could be, colours nothing and stays stored.
- Like a body's, a face's appearance is display metadata, never an input to a
  shape.
"""

import hashlib
import json
import re
import uuid
from typing import Annotated, Any, cast

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
)

from loft_wire.appearances import (
    OPTIONAL_LOOK,
    AppearanceFinish,
    BodyAppearance,
    BodyAppearanceList,
    HexColor,
    LookName,
)

#: At most this many coloured faces on one part (work bound).
MAX_FACE_APPEARANCES = 2000

FaceName = Annotated[str, StringConstraints(min_length=1, max_length=512)]
FaceDigest = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{32}$")]
FaceDigestText = Annotated[str, StringConstraints(max_length=8192)]


class AppearanceFace(BaseModel):
    """Which face an appearance is for."""

    base_feature_id: uuid.UUID = Field(
        description="The body the face was named on, by the id of the feature or "
        "plugin member that created it, as in a body's appearance. It stays the "
        "same when that body is later joined to another"
    )
    topo_name: FaceName = Field(
        description="The face's persistent name, as geometry reports it"
    )
    digests: dict[FaceDigest, FaceDigestText] = Field(
        default_factory=dict[str, str],
        max_length=64,
        exclude_if=lambda digests: not digests,
        description="What each digest in topo_name stands for, as geometry "
        "reports it. Read only when the part is copied; empty when the name has "
        "none, or when a copy cannot carry it over",
    )


class FaceAppearance(AppearanceFace):
    """One face's appearance. It overrides its body's."""

    finish: AppearanceFinish = Field(
        description="The named finish (how the face is shaded), or 'custom'"
    )
    color: HexColor = Field(description="The face's sRGB colour, '#rrggbb'")
    look: LookName | None = OPTIONAL_LOOK


def _one_per_face(entries: list[FaceAppearance]) -> list[FaceAppearance]:
    """Refuse two appearances for one face, as for one body."""
    if len({(e.base_feature_id, e.topo_name) for e in entries}) != len(entries):
        raise ValueError("duplicate appearance for a face")
    return entries


#: A part's coloured faces, at most one entry per face.
FaceAppearanceList = Annotated[
    list[FaceAppearance],
    Field(max_length=MAX_FACE_APPEARANCES),
    AfterValidator(_one_per_face),
]


class PartAppearances(BaseModel):
    """One part's colours in an assembly export, for every occurrence of it."""

    model_config = ConfigDict(extra="forbid")

    part_key: str = Field(
        min_length=1, description="The ``part_key`` of the occurrences it colours"
    )
    appearances: BodyAppearanceList = Field(default_factory=list[BodyAppearance])
    face_appearances: FaceAppearanceList = Field(default_factory=list[FaceAppearance])


#: The list as a request or a file carries it: left out while empty, so an
#: uncoloured part's export request and ``.loft`` keep their bytes.
OPTIONAL_FACE_APPEARANCES = Field(
    default_factory=list[FaceAppearance],
    exclude_if=lambda entries: not entries,
    description="The part's face appearances (APPEARANCE-PER-FACE): each "
    "overrides the colour of the body it is on. Never an input to geometry.",
)


_UUID = re.compile(r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}")
#: A digest that covers feature ids: a shortened label (``:#``), or the names of
#: a split piece's neighbours (``/``), as ``geometry.kernel.naming`` writes them.
_ID_DIGEST = re.compile(r"(:#|/)([0-9a-f]{32})")


class _NotKnownError(Exception):
    """A digest whose text is not stored: its name cannot follow a copy."""


def _digest(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:32]


class _Renamer:
    """Face names through a copy's id *mapping*, spelled as the kernel will spell
    them in the copy: sorted pairs and lists are sorted again, and digests are
    taken again of the renamed text."""

    def __init__(self, mapping: dict[str, str], digests: dict[str, str]) -> None:
        self._mapping = mapping
        self._old = digests
        #: What the digests of the names made here stand for.
        self.digests: dict[str, str] = {}

    def name(self, name: str) -> str:
        start = name.find("[")
        if start < 0:
            return self._plain(name)
        # A label that holds an edge's name, a JSON pair of face names.
        try:
            pair, end = json.JSONDecoder().raw_decode(name, start)
        except ValueError:
            return self._plain(name)
        return (
            self._plain(name[:start])
            + self._listed(pair, _PAIR)
            + self.name(name[end:])
        )

    def _listed(self, names: Any, separators: tuple[str, str] | None) -> str:
        if not isinstance(names, list) or not all(
            isinstance(item, str) for item in cast(list[Any], names)
        ):
            raise _NotKnownError
        renamed = sorted(self.name(item) for item in cast(list[str], names))
        return json.dumps(renamed, separators=separators)

    def _plain(self, text: str) -> str:
        text = _UUID.sub(lambda m: self._mapping.get(m.group(0), m.group(0)), text)
        return _ID_DIGEST.sub(lambda m: m.group(1) + self._again(*m.groups()), text)

    def _again(self, kind: str, digest: str) -> str:
        old = self._old.get(digest)
        if old is None or _digest(old) != digest:
            raise _NotKnownError
        try:
            new = (
                self.name(old) if kind == ":#" else self._listed(json.loads(old), None)
            )
        except ValueError as exc:
            raise _NotKnownError from exc
        made = _digest(new)
        self.digests[made] = new
        return made


#: How an edge's name separates its two face names.
_PAIR = (",", ":")


def remap_face_appearances(
    entries: list[dict[str, Any]] | None, mapping: dict[str, str]
) -> list[dict[str, Any]] | None:
    """Stored face appearances for a copy of the part whose feature ids went
    through *mapping*. A name with a digest nothing is stored for keeps its old
    ids: the copy has no such face, so the colour is listed there as not shown
    and never lands on another face."""
    if not entries:
        return None
    if not mapping:
        return [dict(entry) for entry in entries]
    out: list[dict[str, Any]] = []
    for entry in entries:
        rest = {key: entry[key] for key in entry if key != "digests"}
        renamer = _Renamer(mapping, entry.get("digests") or {})
        try:
            rest["topo_name"] = renamer.name(entry["topo_name"])
            body = str(entry["base_feature_id"])
            rest["base_feature_id"] = mapping.get(body, body)
        except (_NotKnownError, RecursionError):
            out.append(dict(entry))
            continue
        if renamer.digests:
            rest["digests"] = dict(sorted(renamer.digests.items()))
        out.append(rest)
    return out
