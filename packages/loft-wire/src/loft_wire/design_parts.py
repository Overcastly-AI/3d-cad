"""Parts that belong to a design (docs/design/one-file).

A design is an assembly that owns parts: they live in it, are in no list of
their own, and are copied and deleted with it. A component whose part (or
assembly) is a document of its own is linked.
"""

import uuid

from pydantic import BaseModel, ConfigDict, Field

from loft_wire.component_hold import ComponentStart
from loft_wire.parts import PartName


class OwnPart(BaseModel):
    """A part the design owns and shows."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str


class ComponentCreate(BaseModel):
    """``POST /assemblies/{id}/components``: a new, empty part of the design's
    own, placed at its origin or on a face. It takes the design's units."""

    expected_version: int = Field(
        ge=0, description="Optimistic-concurrency guard (design §1.2)"
    )
    name: PartName | None = Field(
        default=None,
        description="What to call the part. Absent: the next free 'Part 1', "
        "'Part 2' of the design.",
    )
    on: ComponentStart | None = Field(
        default=None,
        description="Start on a face of another component. The new one's origin is "
        "at the face's center with Z straight out, and it is held there",
    )


class PartSaveOut(BaseModel):
    """``POST /assemblies/{id}/parts/{part_id}/save-out``: one of the design's own
    parts becomes a part of its own, and the design shows it linked."""

    expected_version: int = Field(
        ge=0, description="Optimistic-concurrency guard (design §1.2)"
    )
    name: PartName = Field(
        description="What to call it. A name taken in the folder is refused (409 "
        "`part_name_taken`)"
    )
    folder_id: uuid.UUID | None = Field(
        default=None, description="The parts folder to file it in; null is unfiled"
    )


class PartCopyHere(BaseModel):
    """``POST /assemblies/{id}/parts/{part_id}/copy-here``: the design gets its own
    copy of a linked part, and every component that showed the part shows the copy."""

    expected_version: int = Field(
        ge=0, description="Optimistic-concurrency guard (design §1.2)"
    )
