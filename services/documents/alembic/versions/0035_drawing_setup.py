"""sheets: a scale of their own; views: alignment

Changing a laid-out sheet's size and scale, and dragging its views:

* ``sheets.scale_num`` / ``sheets.scale_den`` INTEGER NULL: the sheet's scale. A view
  drawn at another one prints its own.
* ``views.aligned`` BOOLEAN NULL: whether the view is held in line with the view it
  projects from.

NULL is what every existing row reads as: the sheet's scale is its first view's and
every view stays exactly where it was, so an issued sheet prints as before. Downgrade
drops the columns.

A sheet with no view and no stored unit gets the millimetres it means, because from
here on a sheet without either is a new one and takes the unit of its first part.

Revision ID: 0035
Revises: 0034
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0035"
down_revision: str | None = "0034"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("sheets", sa.Column("scale_num", sa.Integer(), nullable=True))
    op.add_column("sheets", sa.Column("scale_den", sa.Integer(), nullable=True))
    op.add_column("views", sa.Column("aligned", sa.Boolean(), nullable=True))
    op.execute(
        "UPDATE sheets SET dimension_unit = 'mm' WHERE dimension_unit IS NULL "
        "AND NOT EXISTS (SELECT 1 FROM views WHERE views.sheet_id = sheets.id)"
    )


def downgrade() -> None:
    op.drop_column("views", "aligned")
    op.drop_column("sheets", "scale_den")
    op.drop_column("sheets", "scale_num")
