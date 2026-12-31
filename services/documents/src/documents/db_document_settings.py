"""How a part or an assembly shows its values (documents migrations 0005, 0040).

Presentation only: storage and the kernel stay millimeters and grams. Its own
module because :mod:`documents.db` is at the file-size limit.
"""

import sqlalchemy as sa
from loft_wire.units import DecimalPlaces
from sqlalchemy.orm import Mapped, mapped_column

#: The columns, for whatever copies, stores or restores a document whole.
DOCUMENT_SETTINGS = ("length_unit", "mass_unit", "decimal_places")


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


def stored_places(places: DecimalPlaces) -> int | None:
    """*places* as the column holds it."""
    return None if places == "auto" else places
