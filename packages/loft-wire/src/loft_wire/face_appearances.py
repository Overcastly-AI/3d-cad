"""Face appearances (APPEARANCE-PER-FACE): the colour of single faces.

A machined face, a sealing face, a painted panel. As in Fusion 360 and
SolidWorks, a face's colour overrides its body's, and clearing it shows the
body's again.

- A face is stored by its persistent name, the name a feature's own face
  reference stores (``geometry.kernel.naming``), and the body that name was given
  on: a cut through two bodies names a face of each alike. So the colour follows
  the face through edits, and to a copy of the part (:mod:`loft_wire.topo_names`).
- Geometry alone decides which faces an entry colours
  (:mod:`geometry.appearance`). An entry whose face is gone, or that several
  unrelated faces could be, colours nothing and stays stored.
- Like a body's, a face's appearance is display metadata, never an input to a
  shape.
"""

import uuid
from typing import Annotated, Any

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
from loft_wire.topo_names import rename_topo_name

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
        "reports it. Kept for a Loft older than `naming_ids`, which reads it "
        "when the part is copied; empty when the name has none",
    )


class FaceAppearance(AppearanceFace):
    """One face's appearance. It overrides its body's."""

    finish: AppearanceFinish = Field(
        description="The named finish (how the face is shaded), or 'custom'"
    )
    color: HexColor = Field(description="The face's sRGB color, '#rrggbb'")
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
    """One part's colors in an assembly export, for every occurrence of it."""

    model_config = ConfigDict(extra="forbid")

    part_key: str = Field(
        min_length=1, description="The ``part_key`` of the occurrences it colors"
    )
    appearances: BodyAppearanceList = Field(default_factory=list[BodyAppearance])
    face_appearances: FaceAppearanceList = Field(default_factory=list[FaceAppearance])


#: The list as a request or a file carries it: left out while empty, so an
#: uncoloured part's export request and ``.loft`` keep their bytes.
OPTIONAL_FACE_APPEARANCES = Field(
    default_factory=list[FaceAppearance],
    exclude_if=lambda entries: not entries,
    description="The part's face appearances (APPEARANCE-PER-FACE): each "
    "overrides the color of the body it is on. Never an input to geometry.",
)


def remap_face_appearances(
    entries: list[dict[str, Any]] | None, mapping: dict[str, str]
) -> list[dict[str, Any]] | None:
    """Stored face appearances for a copy of the part whose feature ids went
    through *mapping*. Digests stay: the copy's faces are named with the same
    ones (:mod:`loft_wire.topo_names`)."""
    if not entries:
        return None
    out: list[dict[str, Any]] = []
    for entry in entries:
        body = str(entry["base_feature_id"])
        out.append(
            {
                **entry,
                "base_feature_id": mapping.get(body, body),
                "topo_name": rename_topo_name(entry["topo_name"], mapping),
            }
        )
    return out
