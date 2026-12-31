"""A person's own materials (MATERIALS-MECHANICAL): a name, a density, a look.

Each is kept on the account that made it, and a document that uses one holds a
whole copy (:attr:`loft_wire.materials.MaterialAssignment.custom`). So a part
weighs the same after its material was edited or deleted, in an old version, in
another account and from a ``.loft`` file; it changes only when someone asks for
the newer one.

The density is kept as it was typed, beside the kg/m^3 it comes to: ``0.101``
lb/in^3 reads back as ``0.101``.
"""

import uuid
from collections.abc import Mapping
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal, Self

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)

from loft_wire.appearances import LookName
from loft_wire.looks import KnownLook
from loft_wire.names import has_unsafe_name_chars

DensityUnit = Literal["kg/m3", "g/cm3", "lb/in3"]

#: kg/m^3 in one of each unit. A pound is 0.45359237 kg and an inch 0.0254 m,
#: both exact.
KG_M3_PER: Mapping[DensityUnit, Decimal] = {
    "kg/m3": Decimal(1),
    "g/cm3": Decimal(1000),
    "lb/in3": Decimal("0.45359237") / Decimal("0.0254") ** 3,
}

#: Above the densest metal there is (osmium, 22 590 kg/m^3).
MAX_DENSITY_KG_M3 = 25_000

#: Most materials of one account, and most in one document.
MAX_USER_MATERIALS = 200

CUSTOM_PREFIX = "custom:"

#: How a body names a material of its document's ``custom`` list.
CustomMaterialKey = Annotated[
    str,
    StringConstraints(
        pattern=r"^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
    ),
]


def custom_key(material_id: uuid.UUID) -> CustomMaterialKey:
    return f"{CUSTOM_PREFIX}{material_id}"


def density_of(text: str, unit: DensityUnit) -> float:
    """What a typed density comes to, in kg/m^3."""
    return float(Decimal(text) * KG_M3_PER[unit])


def _storable(value: str) -> str:
    if has_unsafe_name_chars(value):
        raise ValueError(
            "Use one line of text, without control or text-direction characters."
        )
    return value


class CustomMaterialFields(BaseModel):
    """What a person types to make a material."""

    name: Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=80),
        AfterValidator(_storable),
    ]
    density_text: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True,
            max_length=20,
            pattern=r"^([0-9]+(\.[0-9]*)?|\.[0-9]+)$",
        ),
    ] = Field(description="The density as typed, a plain number: '0.101'")
    density_unit: DensityUnit = Field(description="The unit it was typed in")
    look: LookName = Field(description="The look it is drawn with, by its key")
    source_text: Annotated[
        str,
        StringConstraints(strip_whitespace=True, max_length=200),
        AfterValidator(_storable),
    ] = Field(
        default="", description="Where the density is from, in the person's words"
    )

    @model_validator(mode="after")
    def _weighs_something(self) -> Self:
        density = density_of(self.density_text, self.density_unit)
        if not 0 < density <= MAX_DENSITY_KG_M3:
            raise ValueError(
                f"A density is above 0 and at most {MAX_DENSITY_KG_M3:,} kg/m3."
            )
        return self


class CustomMaterial(CustomMaterialFields):
    """The copy a document holds."""

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    density_kg_m3: float = Field(
        gt=0, le=MAX_DENSITY_KG_M3, description="The typed density in kg/m^3"
    )

    @model_validator(mode="after")
    def _one_density(self) -> Self:
        """What is shown and what is weighed with are the same density."""
        typed = density_of(self.density_text, self.density_unit)
        if abs(self.density_kg_m3 - typed) > 1e-9 * typed:
            raise ValueError(
                f"density_kg_m3 is {self.density_kg_m3}, but {self.density_text} "
                f"{self.density_unit} is {typed}."
            )
        return self


class UserMaterial(CustomMaterial):
    """One of the caller's own materials."""

    version: int = Field(ge=1, description="Goes up by one with every edit")
    updated_at: datetime


class _TypedMaterial(CustomMaterialFields):
    """The fields as a person sets them: the look is one there is."""

    look: KnownLook = Field(description="The look it is drawn with, by its key")


class UserMaterialCreate(_TypedMaterial):
    id: uuid.UUID | None = Field(
        default=None,
        description="Keep the id of a material a document already holds, so the "
        "two stay the same one ('Save to my materials'); left out, a new id",
    )


class UserMaterialUpdate(_TypedMaterial):
    """Every field, replacing what is stored."""

    expected_version: int = Field(
        ge=1, description="The version the edit began from; 409 when it is older"
    )


class UserMaterialList(BaseModel):
    materials: list[UserMaterial] = Field(description="By name")
