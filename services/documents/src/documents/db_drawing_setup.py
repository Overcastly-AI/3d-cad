"""The columns a releasable, re-laid-out sheet adds (migrations 0034 and 0035).

Mixins, so :mod:`documents.db` stays under the file-size limit.
"""

from typing import Any

import sqlalchemy as sa
from loft_wire.drawings import ViewScale
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Mapped, mapped_column

_JSON = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


class SheetReleaseColumns:
    """Revision rows, the general tolerance and the dimensions' unit. NULL is a sheet
    that states none, and prints in millimetres."""

    revisions: Mapped[list[dict[str, Any]] | None] = mapped_column(_JSON, nullable=True)
    general_tolerance: Mapped[dict[str, Any] | None] = mapped_column(
        _JSON, nullable=True
    )
    dimension_unit: Mapped[str | None] = mapped_column(sa.String(8), nullable=True)


class SheetScaleColumns:
    """NULL is a sheet stored before it had a scale: it reads its first view's."""

    scale_num: Mapped[int | None] = mapped_column(sa.Integer(), nullable=True)
    scale_den: Mapped[int | None] = mapped_column(sa.Integer(), nullable=True)

    @property
    def scale(self) -> ViewScale | None:
        if self.scale_num is None or self.scale_den is None:
            return None
        return ViewScale(numerator=self.scale_num, denominator=self.scale_den)


class ViewAlignedColumn:
    """NULL is a view placed before alignment existed: it stays where it was."""

    aligned: Mapped[bool | None] = mapped_column(sa.Boolean(), nullable=True)
