"""What makes a sheet releasable: revisions, general tolerance, unit, and the placed
title block and revision table.

Split from :mod:`loft_wire.drawings` (FILE-SIZE-RATCHET): the mixins below are bases
of the sheet DTOs, every field is additive, and a sheet that sets none of them
serializes and composes as it always did.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, field_validator

from loft_wire.drawing_house import ADDITIVE
from loft_wire.drawing_tolerance import DrawingUnit, GeneralTolerance, printable
from loft_wire.materials import MaterialAssignment

#: Most revision rows on one sheet (work bound).
MAX_REVISIONS = 50


def _cell(max_length: int) -> StringConstraints:
    return StringConstraints(strip_whitespace=True, max_length=max_length)


class Revision(BaseModel):
    """One row of the revision table, in the user's words."""

    revision: Annotated[str, _cell(10)] = Field(description="Revision ('A', '02')")
    description: Annotated[str, _cell(200)] = Field(
        default="", description="What changed"
    )
    date: Annotated[str, _cell(20)] = Field(default="", description="Free-text date")
    by: Annotated[str, _cell(40)] = Field(default="", description="Who approved it")

    @field_validator("revision", "description", "date", "by")
    @classmethod
    def _prints(cls, value: str) -> str:
        return printable(value)


class SheetReleaseFields(BaseModel):
    """The stored half: on the sheet, and on the layout it composes from."""

    revisions: list[Revision] = Field(
        default_factory=list[Revision],
        max_length=MAX_REVISIONS,
        **ADDITIVE,
        description="Revision table rows, oldest first; empty = no table",
    )
    general_tolerance: GeneralTolerance | None = Field(
        default=None,
        **ADDITIVE,
        description="The tolerance of every dimension that carries none, printed in "
        "the title block; null = the sheet states none",
    )
    dimension_unit: DrawingUnit | None = Field(
        default=None,
        **ADDITIVE,
        description="The unit dimensions print in; null = millimetres",
    )

    @field_validator("revisions", mode="before")
    @classmethod
    def _null_is_none(cls, value: object) -> object:
        return [] if value is None else value  # a row stored before the column


class SheetReleaseUpdate(BaseModel):
    """The same fields on a sheet update: omitted = unchanged."""

    revisions: list[Revision] | None = Field(
        default=None,
        max_length=MAX_REVISIONS,
        description="Replacement revision rows, all of them (empty removes the "
        "table; omitted leaves it)",
    )
    general_tolerance: GeneralTolerance | None = Field(
        default=None,
        description="Replacement general tolerance; an explicit null removes it, "
        "omitted leaves it",
    )
    dimension_unit: DrawingUnit | None = Field(
        default=None, description="The unit dimensions print in; omitted leaves it"
    )


class SheetReleaseLayout(SheetReleaseFields):
    """The layout's half: also which sheet of how many this is."""

    sheet_number: int = Field(
        default=1, ge=1, description="This sheet's place in the drawing (SHEET n OF m)"
    )
    sheet_count: int = Field(default=1, ge=1, description="Sheets in the drawing")


class PartMassInput(BaseModel):
    """What the title block's MATERIAL and MASS are read from."""

    part_materials: MaterialAssignment | None = Field(
        default=None,
        **ADDITIVE,
        description="What the drawn part's bodies are made of; geometry returns the "
        "material's name and the measured mass. Null = not asked for.",
    )


class PartMassResult(BaseModel):
    """The drawn part's own material and mass, for the title block."""

    material: str | None = Field(
        default=None,
        **ADDITIVE,
        description="Name of the part's material ('Steel / Brass' when its bodies "
        "differ); null when none is assigned",
    )
    mass_g: float | None = Field(
        default=None,
        **ADDITIVE,
        description="Measured mass (g); null when a body has no material",
    )


# --- the placed blocks -----------------------------------------------------------


class ComposedBlockLine(BaseModel):
    """A rule of a block, sheet mm."""

    x1: float
    y1: float
    x2: float
    y2: float
    role: Literal["frame", "rule"] = Field(description="Outer frame, or inner rule")


class ComposedBlockCircle(BaseModel):
    """A circle of the projection symbol, sheet mm."""

    cx: float
    cy: float
    r: float


class ComposedBlockText(BaseModel):
    """One line of a block's text: left end of its baseline, sheet mm."""

    x: float
    y: float
    size_mm: float
    role: Literal["caption", "value"]
    text: str


class ComposedBlockCell(BaseModel):
    """One cell's box, so the sheet on screen can be edited where it is clicked."""

    key: str = Field(
        description="What the cell shows: a TitleBlock field ('part_number'), "
        "'general_tolerance', 'scale', 'size', 'sheet', 'projection', or "
        "'revision:<row>:<field>'"
    )
    x: float
    y: float
    width: float
    height: float
    value: str = Field(description="The whole value, before wrapping")
    derived: bool = Field(
        default=False,
        description="True when the value was read from the part or the sheet, not "
        "typed by the user",
    )


class ComposedSheetBlock(BaseModel):
    """A placed title block or revision table: every renderer draws these lines,
    circles and texts as they are, so the screen, SVG, PDF and DXF cannot differ."""

    kind: Literal["title_block", "revision_table"]
    x: float
    y: float
    width: float
    height: float
    lines: list[ComposedBlockLine]
    circles: list[ComposedBlockCircle] = Field(
        default_factory=list[ComposedBlockCircle]
    )
    texts: list[ComposedBlockText]
    cells: list[ComposedBlockCell]


class SheetBlocks(BaseModel):
    """What a sheet with the full title block or revisions adds when composed."""

    blocks: list[ComposedSheetBlock] = Field(
        default_factory=list[ComposedSheetBlock],
        **ADDITIVE,
        description="Placed full title block and revision table. When a "
        "`title_block` block is here it is drawn instead of the short `title_block`.",
    )
