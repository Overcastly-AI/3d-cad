"""how a document writes its sizes: decimals, fractions or significant digits

``parts`` and ``assemblies`` gain ``size_display`` ('decimals'),
``fraction_denominator`` (16) and ``significant_digits`` (4). Every document
shows decimals today, so nothing changes on screen until someone chooses.

Downgrade drops all three, and with them every choice made since.

Revision ID: 0042
Revises: 0040
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0042"
down_revision: str | None = "0040"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLES = ("parts", "assemblies")


def upgrade() -> None:
    for table in _TABLES:
        op.add_column(
            table,
            sa.Column(
                "size_display",
                sa.String(16),
                nullable=False,
                server_default=sa.text("'decimals'"),
            ),
        )
        for name, value in (("fraction_denominator", 16), ("significant_digits", 4)):
            op.add_column(
                table,
                sa.Column(
                    name,
                    sa.Integer(),
                    nullable=False,
                    server_default=sa.text(str(value)),
                ),
            )


def downgrade() -> None:
    for table in reversed(_TABLES):
        for name in ("significant_digits", "fraction_denominator", "size_display"):
            op.drop_column(table, name)
