"""Tolerances: on one dimension, and the sheet's general tolerance.

A dimension's tolerance is what SolidWorks' and Fusion's dimension properties
offer: symmetric (``±0.1``), deviation (``+0.1/-0.05``), limits (``40.1/39.95``),
basic (boxed), reference (in brackets) or an ISO 286 fit (``H7``). The user sets
every one; Loft never adds one of its own.

Numbers are kept in the unit they were typed in (``unit``), so ``.005`` in stays
exactly ``.005`` on an inch sheet. How they are rounded and printed is one rule,
in ``geometry.drawings.tolerance``.
"""

import unicodedata
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

#: The unit a sheet prints its lengths in. Null on a sheet means millimetres, as
#: every drawing printed before the choice existed.
DrawingUnit = Literal["mm", "in"]

#: The unit a tolerance was typed in; an angle's tolerance is in degrees.
ToleranceUnit = Literal["mm", "in", "deg"]

_UNIT_DESC = "The unit the numbers were typed in ('deg' on an angle)"

#: A tolerance number. Bounded so that a slip (1e30) is refused, not printed.
Deviation = Annotated[float, Field(ge=-10_000, le=10_000, allow_inf_nan=False)]


class SymmetricTolerance(BaseModel):
    """``40 ±0.1``: the same deviation either way."""

    type: Literal["symmetric"] = "symmetric"
    plus_minus: float = Field(
        gt=0, le=10_000, allow_inf_nan=False, description="The ± value"
    )
    unit: ToleranceUnit = Field(default="mm", description=_UNIT_DESC)


class _TwoDeviations(BaseModel):
    upper: Deviation = Field(description="Upper deviation from the size (signed)")
    lower: Deviation = Field(description="Lower deviation from the size (signed)")
    unit: ToleranceUnit = Field(default="mm", description=_UNIT_DESC)

    @model_validator(mode="after")
    def _ordered(self) -> "_TwoDeviations":
        if self.upper <= self.lower:
            raise ValueError("The upper deviation must be greater than the lower one.")
        return self


class DeviationTolerance(_TwoDeviations):
    """``40 +0.1/-0.05``: two signed deviations."""

    type: Literal["deviation"] = "deviation"


class LimitsTolerance(_TwoDeviations):
    """``40.1/39.95``: the largest and smallest size, from two signed deviations.

    The deviations are stored, not the sizes, so the limits follow the model.
    """

    type: Literal["limits"] = "limits"


class BasicTolerance(BaseModel):
    """A basic (theoretically exact) dimension: the value in a box."""

    type: Literal["basic"] = "basic"


class ReferenceTolerance(BaseModel):
    """A reference dimension: the value in brackets, for information only."""

    type: Literal["reference"] = "reference"


#: The ISO 286 tolerance classes Loft holds a checked table for (sizes to 500 mm).
#: JS7 and coarser JS are left out: ISO 286-1 allows two roundings of their values.
FitClass = Literal[
    "D9", "D10", "E8", "E9", "F7", "F8", "G6", "G7",
    "H6", "H7", "H8", "H9", "H10", "H11", "JS6",
    "K6", "K7", "M7", "N7", "N9", "P7", "P9", "R7", "S7",
    "c11", "d9", "d10", "e8", "f6", "f7", "g5", "g6",
    "h5", "h6", "h7", "h8", "h9", "h10", "h11", "js6",
    "k5", "k6", "m5", "m6", "n6", "p6", "r6", "s6", "u6",
]  # fmt: skip


class FitTolerance(BaseModel):
    """``Ø10 H7``: an ISO 286 class, alone or with its deviations or limits."""

    type: Literal["fit"] = "fit"
    fit: FitClass = Field(description="Tolerance class: capital for a hole ('H7')")
    show: Literal["class", "deviations", "limits"] = Field(
        default="class",
        description="Print the class alone ('Ø10 H7'), with its deviations "
        "('Ø10 H7 (+0.015/0)') or with its limits ('Ø10 H7 (10.015/10)')",
    )


#: One dimension's tolerance (null on a dimension: none).
DimensionTolerance = Annotated[
    SymmetricTolerance
    | DeviationTolerance
    | LimitsTolerance
    | BasicTolerance
    | ReferenceTolerance
    | FitTolerance,
    Field(discriminator="type"),
]


#: The scripts the drawing fonts carry, beside the Western European code page:
#: Latin Extended-A, the Romanian comma letters, Greek, Cyrillic, Vietnamese.
_SCRIPTS = (
    (0x0100, 0x017F),
    (0x0218, 0x021B),
    (0x0386, 0x03CE),
    (0x0400, 0x045F),
    (0x0490, 0x049B),
    (0x04A2, 0x04A5),
    (0x04AA, 0x04B3),
    (0x04D8, 0x04E9),
    (0x01A0, 0x01A1),
    (0x01AF, 0x01B0),
    (0x1EA0, 0x1EF9),
)


def _carried(char: str) -> bool:
    try:
        char.encode("cp1252")
    except UnicodeEncodeError:
        return any(low <= ord(char) <= high for low, high in _SCRIPTS)
    return True


def printable(text: str) -> str:
    """Refuse text the PDF and DXF fonts cannot carry (they would print a blank)."""
    text = unicodedata.normalize("NFC", text)
    for char in text:
        if not _carried(char):
            raise ValueError(
                f"'{char}' cannot be printed on a drawing; use plain text."
            )
    if not text.isprintable():
        raise ValueError("Use one line of plain text.")
    return text


def validate_dimension_text(text: str | None) -> str | None:
    """A prefix or suffix: null when blank, refused when it cannot be printed."""
    return printable(text) if text else None


#: Text before or after a dimension's value ("2X", "TYP").
DimensionAffix = Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)]


# --- the sheet's general tolerance -----------------------------------------------


class Iso2768Tolerance(BaseModel):
    """``ISO 2768-mK``: the general tolerance classes of ISO 2768-1 and -2."""

    type: Literal["iso2768"] = "iso2768"
    linear: Literal["f", "m", "c", "v"] = Field(
        description="ISO 2768-1 class: fine, medium, coarse, very coarse"
    )
    geometric: Literal["H", "K", "L"] | None = Field(
        default=None, description="ISO 2768-2 geometrical class, or none"
    )


class DecimalPlaceRow(BaseModel):
    """``.XX ±.01``: the tolerance of sizes printed with ``places`` decimals."""

    places: int = Field(ge=0, le=4, description="Decimal places printed")
    plus_minus: float = Field(gt=0, le=10_000, allow_inf_nan=False)


class DecimalPlaceTolerance(BaseModel):
    """Tolerances by decimal places, as inch drawings state them (ASME Y14.5)."""

    type: Literal["decimal_places"] = "decimal_places"
    unit: DrawingUnit = Field(default="in", description="Unit of the ± values")
    rows: list[DecimalPlaceRow] = Field(min_length=1, max_length=5)
    angle_deg: float | None = Field(
        default=None,
        gt=0,
        le=180,
        allow_inf_nan=False,
        description="± on angles (degrees), or none stated",
    )

    @model_validator(mode="after")
    def _one_row_per_places(self) -> "DecimalPlaceTolerance":
        places = [row.places for row in self.rows]
        if len(set(places)) != len(places):
            raise ValueError("State each number of decimal places once.")
        return self


class TextTolerance(BaseModel):
    """Any other general tolerance, in the user's own words."""

    type: Literal["text"] = "text"
    text: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)
    ]

    @field_validator("text")
    @classmethod
    def _prints(cls, value: str) -> str:
        return printable(value)


#: The tolerance of every dimension that carries none (null on a sheet: not stated).
GeneralTolerance = Annotated[
    Iso2768Tolerance | DecimalPlaceTolerance | TextTolerance,
    Field(discriminator="type"),
]
