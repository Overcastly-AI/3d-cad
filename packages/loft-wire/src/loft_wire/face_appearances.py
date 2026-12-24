"""Face appearances (APPEARANCE-PER-FACE): the colour of single faces.

A machined face, a sealing face, a painted panel. As in Fusion 360 and
SolidWorks, a face's colour overrides its body's, and clearing it shows the
body's again.

- A face is stored by its persistent name, the name a feature's own face
  reference stores (``geometry.kernel.naming``), so the colour follows the face
  through edits. :attr:`FaceAppearance.spot` identifies the same face by its
  exact shape and place, and is read only when the name cannot be used (a copy
  of the part drops names that hash the original's feature ids).
- Geometry alone decides which faces an entry colours
  (:mod:`geometry.appearance`). An entry whose face is gone, or that several
  unrelated faces could be, colours nothing and stays stored.
- Like a body's, a face's appearance is display metadata, never an input to a
  shape.
"""

import json
import re
from typing import Annotated, Any, cast

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
)

from loft_wire.appearances import (
    AppearanceFinish,
    BodyAppearance,
    BodyAppearanceList,
    HexColor,
)

#: At most this many coloured faces on one part (work bound).
MAX_FACE_APPEARANCES = 2000

FaceName = Annotated[str, StringConstraints(min_length=1, max_length=512)]
FaceSpot = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{32}$")]


class AppearanceFace(BaseModel):
    """Which face an appearance is for."""

    topo_name: FaceName | None = Field(
        default=None,
        description="The face's persistent name, as geometry reports it; null "
        "when it has none that can be used",
    )
    spot: FaceSpot = Field(
        description="Digest of the face's shape and place when it was coloured, "
        "read only when topo_name is null"
    )


class FaceAppearance(AppearanceFace):
    """One face's appearance. It overrides its body's."""

    finish: AppearanceFinish = Field(
        description="The named finish (how the face is shaded), or 'custom'"
    )
    color: HexColor = Field(description="The face's sRGB colour, '#rrggbb'")


def _face_key(entry: AppearanceFace) -> tuple[str, str]:
    return ("name", entry.topo_name) if entry.topo_name else ("spot", entry.spot)


def _one_per_face(entries: list[FaceAppearance]) -> list[FaceAppearance]:
    """Refuse two appearances for one face, as for one body."""
    if len({_face_key(entry) for entry in entries}) != len(entries):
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
#: A digest that covers feature ids: a shortened label, or a split piece's
#: neighbours (``geometry.kernel.naming``).
_ID_DIGEST = re.compile(r":#[0-9a-f]{32}|/[0-9a-f]{32}")


def _renamed(name: str, mapping: dict[str, str]) -> str:
    """*name* with every feature id mapped. A label that holds an edge name (a
    JSON pair of face names) is sorted again, as the kernel writes it."""
    start = name.find("[")
    if start >= 0:
        try:
            pair: Any = json.loads(name[start:])
        except ValueError:
            pair = None
        if isinstance(pair, list) and all(
            isinstance(item, str) for item in cast(list[Any], pair)
        ):
            inner = sorted(_renamed(item, mapping) for item in cast(list[str], pair))
            head = _renamed(name[:start], mapping)
            return head + json.dumps(inner, separators=(",", ":"))
    return _UUID.sub(lambda m: mapping.get(m.group(0), m.group(0)), name)


def remap_face_appearances(
    entries: list[dict[str, Any]] | None, mapping: dict[str, str]
) -> list[dict[str, Any]] | None:
    """Stored face appearances for a copy of the part whose feature ids went
    through *mapping*. A name that hashes the old ids cannot be rewritten: it is
    dropped, and ``spot`` finds the face, which a fresh copy has in the same
    place."""
    if not entries:
        return None
    if not mapping:
        return [dict(entry) for entry in entries]
    out: list[dict[str, Any]] = []
    seen: set[tuple[str | None, str | None]] = set()
    for entry in entries:
        name: str | None = entry.get("topo_name")
        if name is not None:
            name = None if _ID_DIGEST.search(name) else _renamed(name, mapping)
        # Two entries without a name on one spot would be one face twice.
        key = (name, None if name is not None else entry.get("spot"))
        if key not in seen:
            seen.add(key)
            out.append({**entry, "topo_name": name})
    return out
