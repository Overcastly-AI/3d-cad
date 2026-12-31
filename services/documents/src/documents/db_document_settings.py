"""How a part or an assembly shows its values (documents migrations 0005,
0040, 0042).

Presentation only: storage and the kernel stay millimeters and grams. Its own
module because :mod:`documents.db` is at the file-size limit.
"""

from typing import Any

import sqlalchemy as sa
from loft_wire.units import (
    DEFAULT_FRACTION_DENOMINATOR,
    DEFAULT_SIGNIFICANT_DIGITS,
    DEFAULT_SIZE_DISPLAY,
    DecimalPlaces,
    SizeDisplayUpdate,
)
from sqlalchemy.orm import Mapped, mapped_column

#: The columns, for whatever copies, stores or restores a document whole.
SIZE_DISPLAY = ("size_display", "fraction_denominator", "significant_digits")
DOCUMENT_SETTINGS = ("length_unit", "mass_unit", "decimal_places", *SIZE_DISPLAY)


class DocumentSettings:
    """The columns ``parts`` and ``assemblies`` share."""

    length_unit: Mapped[str] = mapped_column(
        sa.String(8), nullable=False, default="mm", server_default=sa.text("'mm'")
    )
    #: ``auto`` follows the length unit.
    mass_unit: Mapped[str] = mapped_column(
        sa.String(8), nullable=False, default="auto", server_default=sa.text("'auto'")
    )
    #: NULL is ``auto``: as many as the unit needs.
    decimal_places: Mapped[int | None] = mapped_column(sa.Integer())
    size_display: Mapped[str] = mapped_column(
        sa.String(16),
        nullable=False,
        default=DEFAULT_SIZE_DISPLAY,
        server_default=sa.text(f"'{DEFAULT_SIZE_DISPLAY}'"),
    )
    fraction_denominator: Mapped[int] = mapped_column(
        sa.Integer(),
        nullable=False,
        default=DEFAULT_FRACTION_DENOMINATOR,
        server_default=sa.text(str(DEFAULT_FRACTION_DENOMINATOR)),
    )
    significant_digits: Mapped[int] = mapped_column(
        sa.Integer(),
        nullable=False,
        default=DEFAULT_SIGNIFICANT_DIGITS,
        server_default=sa.text(str(DEFAULT_SIGNIFICANT_DIGITS)),
    )


def stored_places(places: DecimalPlaces) -> int | None:
    """*places* as the column holds it."""
    return None if places == "auto" else places


def size_display_of(source: object) -> dict[str, Any]:
    """The size display columns, from a request or a ``.loft`` tree that has them."""
    return {name: getattr(source, name) for name in SIZE_DISPLAY}


def size_display_changes(
    request: SizeDisplayUpdate, stored: DocumentSettings
) -> dict[str, Any]:
    """Those *request* gives another value than *stored* has."""
    return {
        name: value
        for name, value in size_display_of(request).items()
        if value is not None and value != getattr(stored, name)
    }
