"""sheets: revisions, general tolerance and unit; views: several sections

What a released drawing carries (docs/reference-parts/benchmark-2026-12b.md,
gaps 8 and 9):

* ``sheets.revisions`` JSONB NULL: the revision table's rows.
* ``sheets.general_tolerance`` JSONB NULL: the tolerance of every dimension that
  carries none.
* ``sheets.dimension_unit`` VARCHAR(8) NULL: 'mm' or 'in'.
* ``uq_views_sheet_projection`` becomes a UNIQUE index over every view but the
  sections, so one sheet holds SECTION A-A, B-B and so on.

NULL is what every existing sheet reads as, and prints as it always did, so no row
is rewritten. A dimension's tolerance lives inside its ``params`` JSONB and needs no
column.

Downgrade drops the columns, and every section but the first of each sheet (with its
dimensions), because the old constraint allows only one.

Revision ID: 0034
Revises: 0033
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0034"
down_revision: str | None = "0033"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_JSON = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")
_NOT_A_SECTION = sa.text("projection <> 'section'")


def upgrade() -> None:
    op.add_column("sheets", sa.Column("revisions", _JSON, nullable=True))
    op.add_column("sheets", sa.Column("general_tolerance", _JSON, nullable=True))
    op.add_column("sheets", sa.Column("dimension_unit", sa.String(8), nullable=True))
    op.drop_constraint("uq_views_sheet_projection", "views", type_="unique")
    op.create_index(
        "uq_views_sheet_projection",
        "views",
        ["sheet_id", "projection"],
        unique=True,
        postgresql_where=_NOT_A_SECTION,
    )


def downgrade() -> None:
    op.drop_index("uq_views_sheet_projection", table_name="views")
    op.execute(
        sa.text(
            "DELETE FROM views WHERE id IN ("
            "  SELECT id FROM ("
            "    SELECT id, row_number() OVER ("
            "      PARTITION BY sheet_id, projection ORDER BY order_index, id"
            "    ) AS rn FROM views"
            "  ) ranked WHERE ranked.rn > 1"
            ")"
        )
    )
    # The append position is count(*): close the holes the delete left. Parked
    # first, so no row meets one not yet renumbered (as in 0011).
    op.execute(sa.text("UPDATE views SET order_index = order_index + 1000000"))
    op.execute(
        sa.text(
            "UPDATE views SET order_index = ranked.new_index FROM ("
            "  SELECT id, (row_number() OVER ("
            "    PARTITION BY sheet_id ORDER BY order_index, id"
            "  ) - 1) AS new_index FROM views"
            ") AS ranked WHERE views.id = ranked.id"
        )
    )
    op.create_unique_constraint(
        "uq_views_sheet_projection", "views", ["sheet_id", "projection"]
    )
    op.drop_column("sheets", "dimension_unit")
    op.drop_column("sheets", "general_tolerance")
    op.drop_column("sheets", "revisions")
