"""A sheet's title block: the authored fields, the placed block, and its kind.

Split out of :mod:`loft_wire.drawings` (FILE-SIZE-RATCHET) and re-exported from it,
so every import and every generated schema name is unchanged.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, field_validator

from loft_wire.drawing_house import ADDITIVE
from loft_wire.drawing_tolerance import printable

#: Upper bound for a title-block free-text field (design §9 open-q 6: v1 holds
#: free text; a structured/field-mapped title block is a fast-follow).
TITLE_BLOCK_FIELD_MAX_LENGTH = 500

#: A bounded title-block field (whitespace-trimmed; empty allowed → treated as
#: unset by the caller). Free text in v1 (design §9 open-q 6).
TitleBlockField = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=TITLE_BLOCK_FIELD_MAX_LENGTH),
]

#: A field of the full title block: bounded so that it wraps, never overflows.
TitleBlockCell = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=120)
]


class TitleBlock(BaseModel):
    """The title-block fields, every one optional and in the user's words.

    ``title``, ``author``, ``date`` and ``notes`` came first; a sheet with only
    those prints the short title block it always printed. ``format`` "full", or any
    field below it, prints the full one. There a null ``material``, ``mass`` or
    ``revision`` is read from the part and the last revision row; text overrides it.
    """

    title: TitleBlockField | None = Field(default=None, description="Drawing title")
    author: TitleBlockField | None = Field(default=None, description="Author / drafter")
    date: TitleBlockField | None = Field(default=None, description="Free-text date")
    notes: TitleBlockField | None = Field(default=None, description="Free-text notes")
    format: Literal["full"] | None = Field(
        default=None, **ADDITIVE, description="'full' prints the full title block"
    )
    part_number: TitleBlockCell | None = Field(default=None, **ADDITIVE)
    description: TitleBlockCell | None = Field(default=None, **ADDITIVE)
    company: TitleBlockCell | None = Field(default=None, **ADDITIVE)
    material: TitleBlockCell | None = Field(
        default=None, **ADDITIVE, description="Null = the part's own material"
    )
    mass: TitleBlockCell | None = Field(
        default=None, **ADDITIVE, description="Null = the part's measured mass"
    )
    finish: TitleBlockCell | None = Field(default=None, **ADDITIVE)
    revision: TitleBlockCell | None = Field(
        default=None, **ADDITIVE, description="Null = the last revision row's"
    )
    checked_by: TitleBlockCell | None = Field(default=None, **ADDITIVE)
    checked_date: TitleBlockCell | None = Field(default=None, **ADDITIVE)
    approved_by: TitleBlockCell | None = Field(default=None, **ADDITIVE)
    approved_date: TitleBlockCell | None = Field(default=None, **ADDITIVE)

    @field_validator(
        "part_number",
        "description",
        "company",
        "material",
        "mass",
        "finish",
        "revision",
        "checked_by",
        "checked_date",
        "approved_by",
        "approved_date",
    )
    @classmethod
    def _prints(cls, value: str | None) -> str | None:
        """Blank is unset; a character no print font carries is refused."""
        return printable(value) if value else None


#: What a sheet drafts, as its title block names it: a part drawing or an assembly
#: drawing (bike round 2: an assembly sheet read "PART DRAWING").
DrawingKind = Literal["part", "assembly"]

#: The title block's fixed kind caption per :data:`DrawingKind` — one table the SVG,
#: PDF and DXF serializers stamp from (the on-screen sheet mirrors it).
DRAWING_KIND_CAPTION: dict[DrawingKind, str] = {
    "part": "LOFT · PART DRAWING",
    "assembly": "LOFT · ASSEMBLY DRAWING",
}


class ComposedTitleBlock(BaseModel):
    """The placed bottom-right title block (drawing-export.md §4.2).

    Geometry (box + the two internal rules) plus the stamped values: the always-on
    drawing ``title`` (truncated to fit), ``scale`` label and ``size`` display, plus
    the OPTIONAL free-text :class:`TitleBlock` fields ``author`` / ``date`` / ``notes``
    (each truncated to fit its cell, ``None`` when unset). The fixed captions ("TITLE" /
    "SCALE" / "SIZE" / the ``kind`` caption ("LOFT · PART DRAWING" or "LOFT · ASSEMBLY
    DRAWING", :data:`DRAWING_KIND_CAPTION`) and, for the optional fields, "DRAWN" /
    "DATE" / "NOTES") are the serializer's rendering constants (matching the on-screen
    title block). A ``None`` optional field is stamped by NO serializer — caption and
    value both omitted — so a title block with no free-text composes byte-identically to
    its pre-free-text golden (the additive posture the notes/bend-table fields carry).
    """

    x: float
    y: float
    width: float
    height: float
    split_x: float = Field(description="X of the vertical rule (left | right cells)")
    mid_y: float = Field(description="Y of the horizontal rule in the right cell")
    title: str = Field(description="Drawing title, truncated to fit the cell")
    scale: str = Field(description="Scale label ('1:1')")
    size: str = Field(description="Sheet size, display form ('A4', 'ANSI A')")
    kind: DrawingKind = Field(
        default="part",
        description="What the sheet drafts; the title block's kind caption reads "
        "'LOFT · PART DRAWING' or 'LOFT · ASSEMBLY DRAWING'",
    )
    author: str | None = Field(
        default=None,
        description="Author/drafter, truncated to fit; None (stamps nothing) when the "
        "authored field is unset or blank",
    )
    date: str | None = Field(
        default=None,
        description="Free-text date, truncated to fit; None (stamps nothing) when the "
        "authored field is unset or blank",
    )
    notes: str | None = Field(
        default=None,
        description="Free-text notes, truncated to fit; None (stamps nothing) when the "
        "authored field is unset or blank",
    )
