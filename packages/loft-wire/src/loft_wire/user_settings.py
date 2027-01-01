"""A user's own settings: how Loft works for them, in every document.

Kept on the account, so they follow the user to another computer. How ONE
document shows its values is saved with that document (:mod:`loft_wire.units`),
and which add-ons are on is :mod:`loft_wire.addons`.
"""

from typing import Literal

from pydantic import BaseModel, Field, StrictBool

from loft_wire.units import (
    DEFAULT_FRACTION_DENOMINATOR,
    DEFAULT_LENGTH_UNIT,
    DEFAULT_SIGNIFICANT_DIGITS,
    DEFAULT_SIZE_DISPLAY,
    DecimalPlaces,
    FractionDenominator,
    LengthUnit,
    SignificantDigits,
    SizeDisplay,
)

ViewSpeed = Literal["slow", "standard", "fast"]


class UserSettings(BaseModel):
    """Every setting, at its default where the user has not set it."""

    new_document_unit: LengthUnit = Field(
        default=DEFAULT_LENGTH_UNIT,
        description="The length unit new parts and assemblies are made in.",
    )
    new_document_size_display: SizeDisplay = Field(
        default=DEFAULT_SIZE_DISPLAY, description="How new documents write sizes."
    )
    new_document_decimal_places: DecimalPlaces = "auto"
    new_document_fraction_denominator: FractionDenominator = (
        DEFAULT_FRACTION_DENOMINATOR
    )
    new_document_significant_digits: SignificantDigits = DEFAULT_SIGNIFICANT_DIGITS
    invert_zoom: StrictBool = Field(
        default=False, description="The wheel zooms the other way."
    )
    orbit_speed: ViewSpeed = "standard"
    pan_speed: ViewSpeed = "standard"
    zoom_speed: ViewSpeed = "standard"
    projection: Literal["perspective", "orthographic"] = Field(
        default="perspective", description="How a document's 3D view opens."
    )
    display_style: Literal["auto", "realistic", "shaded"] = Field(
        default="auto",
        description="'auto' is realistic, unless the computer draws too slowly.",
    )
    group_components: StrictBool = Field(
        default=True,
        description="Identical components share one row, with a count.",
    )
    show_timeline: StrictBool = Field(
        default=True, description="A part shows its timeline."
    )
    show_step_shape: StrictBool = Field(
        default=True,
        description="Resting on a step of the timeline draws the part before it.",
    )


class UserSettingsUpdate(BaseModel):
    """The settings to change; one left out or null stays as it is."""

    new_document_unit: LengthUnit | None = None
    new_document_size_display: SizeDisplay | None = None
    new_document_decimal_places: DecimalPlaces | None = None
    new_document_fraction_denominator: FractionDenominator | None = None
    new_document_significant_digits: SignificantDigits | None = None
    invert_zoom: StrictBool | None = None
    orbit_speed: ViewSpeed | None = None
    pan_speed: ViewSpeed | None = None
    zoom_speed: ViewSpeed | None = None
    projection: Literal["perspective", "orthographic"] | None = None
    display_style: Literal["auto", "realistic", "shaded"] | None = None
    group_components: StrictBool | None = None
    show_timeline: StrictBool | None = None
    show_step_shape: StrictBool | None = None


class UserSettingsResponse(BaseModel):
    """The caller's settings."""

    settings: UserSettings
    stored: bool = Field(
        description="The account has settings of its own. While it has none, a "
        "browser may move in the ones it kept from before (``/adopt``)."
    )
