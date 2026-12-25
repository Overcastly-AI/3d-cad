"""Which faces a part's stored appearances colour now (APPEARANCE-PER-FACE).

The web sends the tree it shows and the part's stored appearances; geometry
answers with one colour per face of that tree's mesh. The query reads the
evaluation it already has: a colour never re-evaluates a feature and never
changes a mesh.
"""

import uuid
from typing import Literal

from pydantic import BaseModel, Field

from loft_wire.appearances import BodyAppearance, BodyAppearanceList, HexColor
from loft_wire.face_appearances import (
    AppearanceFace,
    FaceAppearance,
    FaceAppearanceList,
)
from loft_wire.features import EvaluateTreeRequest
from loft_wire.materials import MaterialKey


class ResolveAppearancesRequest(BaseModel):
    """A feature tree, and the appearances to place on the body it makes."""

    tree: EvaluateTreeRequest
    appearances: BodyAppearanceList = Field(default_factory=list[BodyAppearance])
    face_appearances: FaceAppearanceList = Field(default_factory=list[FaceAppearance])
    with_faces: bool = Field(
        default=False,
        description="Also return the reference to store for each face (the "
        "Appearance panel asks for it, to colour a picked face)",
    )
    with_bodies: bool = Field(
        default=False,
        description="Also return the body each face is on and what it is made of "
        "(the realistic display style asks for it)",
    )


#: ``shown``: the entry colours at least one face. ``gone``: no face of the part
#: is it any more. ``merged``: it became part of a larger face. ``ambiguous``:
#: several faces could be it. Only ``shown`` colours anything.
FaceAppearanceState = Literal["shown", "gone", "merged", "ambiguous"]


class ResolvedFaceAppearance(BaseModel):
    """What one stored face appearance colours now."""

    state: FaceAppearanceState
    faces: list[int] = Field(
        default_factory=list[int],
        description="The faces it stands for, by the mesh's face ordinal",
    )


class ResolvedBody(BaseModel):
    """One body of the mesh, as the realistic display style draws it."""

    base_feature_id: uuid.UUID = Field(
        description="Id of the feature (or plugin member) that created the body"
    )
    material: MaterialKey | None = Field(
        description="What the body is made of; null when nothing says"
    )


class ResolvedAppearances(BaseModel):
    """The colour of every face of a part, for one mesh of it."""

    mesh_glb_id: str | None = Field(
        description="The mesh these face ordinals belong to; draw them on no other"
    )
    palette: list[HexColor] = Field(description="The colours in use")
    face_colors: list[int | None] = Field(
        description="Per face, its colour as an index into ``palette`` (null: the "
        "default grey). Empty when nothing is coloured"
    )
    entries: list[ResolvedFaceAppearance] = Field(
        description="One per ``face_appearances`` entry sent, in order"
    )
    faces: list[AppearanceFace | None] = Field(
        default_factory=list[AppearanceFace | None],
        description="Per face, the reference to store for it, or null when nothing "
        "tells it apart from another face, so it cannot hold a colour of its own "
        "(only when ``with_faces`` was sent)",
    )
    bodies: list[ResolvedBody] = Field(
        default_factory=list[ResolvedBody],
        description="The part's bodies (only when ``with_bodies`` was sent)",
    )
    face_bodies: list[int | None] = Field(
        default_factory=list[int | None],
        description="Per face, the body it is on as an index into ``bodies`` (only "
        "when ``with_bodies`` was sent)",
    )
