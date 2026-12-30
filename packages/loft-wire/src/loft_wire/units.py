"""Document display-unit vocabulary — the single home of the length-unit enum.

docs/design/units.md §"the one load-bearing rule": storage and the kernel are
canonical millimetres, forever. A document's ``length_unit`` is DISPLAY metadata
about how to render/parse its canonical mm values — nothing downstream of the
input cell converts. The enum is declared ONCE here and reused by every document
schema (parts, assemblies) so the literal never drifts per document; ``just gen``
exports it and the ts-client imports the single generated ``LengthUnit`` type
(never re-declared — design §"where each piece lives", point 1).

Only the vocabulary lives here: the exact mm-per-unit conversion factors are a
frontend concern owned by ``packages/design`` (design §"where each piece lives",
point 2) — py-kit never converts, so no factor appears in this package.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, Field, StrictInt

#: The length units a document may be displayed/authored in (design §1). ``mm``
#: is canonical storage; the rest are pure presentation.
LengthUnit = Literal["mm", "cm", "m", "in", "ft"]

#: The default document unit — canonical millimetres. Backward compatible: a
#: document created without a unit (and every pre-units row, backfilled by the
#: migration) reads back ``"mm"``, so nothing observable changes until a user
#: picks another unit (design §1).
DEFAULT_LENGTH_UNIT: LengthUnit = "mm"

#: The unit masses read in. ``auto`` follows the length unit: pounds in an inch
#: or foot document, else grams, and kilograms from 1,000 g. The wire is grams.
MassUnit = Literal["auto", "g", "kg", "oz", "lb"]

#: How many decimals measured and calculated values show. ``auto`` is as many as
#: the unit needs. Never what is stored, exported or meant by a typed number.
DecimalPlaces = Annotated[StrictInt, Field(ge=0, le=8)] | Literal["auto"]

#: How a document writes its sizes. Fractions are of an inch, so a metric
#: document shows decimals whatever is chosen here, and keeps the choice.
SizeDisplay = Literal["decimals", "fractions", "feet_fractions", "significant"]
FractionDenominator = Literal[2, 4, 8, 16, 32, 64, 128]
SignificantDigits = Annotated[StrictInt, Field(ge=2, le=8)]

DEFAULT_SIZE_DISPLAY: SizeDisplay = "decimals"
DEFAULT_FRACTION_DENOMINATOR: FractionDenominator = 16
DEFAULT_SIGNIFICANT_DIGITS = 4

SIZE_DISPLAY_DESCRIPTION = (
    "How sizes are written: with 'decimals' (`decimal_places`), as 'fractions' "
    "of an inch, in feet and inches ('feet_fractions'), or to a number of "
    "'significant' digits. A metric document shows decimals in place of "
    "fractions. Display metadata only: values keep their full precision."
)
FRACTION_DENOMINATOR_DESCRIPTION = "The finest fraction shown, as in the nearest 1/16."
SIGNIFICANT_DIGITS_DESCRIPTION = "How many digits 'significant' shows."
MASS_UNIT_DESCRIPTION = (
    "The unit masses are shown in; 'auto' follows the length unit. Display "
    "metadata only: masses stay grams."
)
DECIMAL_PLACES_DESCRIPTION = (
    "How many decimals values are shown with; 'auto' is as many as the unit "
    "needs. Display metadata only: values keep their full precision."
)


class SizeDisplayChoice(BaseModel):
    """How sizes are written: the fields a part and an assembly share."""

    size_display: SizeDisplay = Field(
        default=DEFAULT_SIZE_DISPLAY, description=SIZE_DISPLAY_DESCRIPTION
    )
    fraction_denominator: FractionDenominator = Field(
        default=DEFAULT_FRACTION_DENOMINATOR,
        description=FRACTION_DENOMINATOR_DESCRIPTION,
    )
    significant_digits: SignificantDigits = Field(
        default=DEFAULT_SIGNIFICANT_DIGITS, description=SIGNIFICANT_DIGITS_DESCRIPTION
    )


class NewDocumentDisplay(SizeDisplayChoice):
    """The same, and the decimals, as a new document starts with them."""

    decimal_places: DecimalPlaces = Field(
        default="auto", description=DECIMAL_PLACES_DESCRIPTION
    )


class SizeDisplayUpdate(BaseModel):
    """A change of them; one left out or null stays as it is."""

    size_display: SizeDisplay | None = Field(
        default=None, description=SIZE_DISPLAY_DESCRIPTION
    )
    fraction_denominator: FractionDenominator | None = Field(
        default=None, description=FRACTION_DENOMINATOR_DESCRIPTION
    )
    significant_digits: SignificantDigits | None = Field(
        default=None, description=SIGNIFICANT_DIGITS_DESCRIPTION
    )


def decimal_places_of(stored: object) -> object:
    """A stored NULL is ``auto``."""
    return "auto" if stored is None else stored
