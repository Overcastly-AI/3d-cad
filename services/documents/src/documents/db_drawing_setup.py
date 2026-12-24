"""The columns of a sheet's own scale and of a view's alignment (migration 0035).

Mixins, so :mod:`documents.db` stays under the file-size limit.
"""

import sqlalchemy as sa
from loft_wire.drawings import ViewScale
from sqlalchemy.orm import Mapped, mapped_column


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
