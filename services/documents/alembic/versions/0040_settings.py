"""document settings (mass unit, decimals) and each user's own settings

``parts`` and ``assemblies`` gain ``mass_unit`` ('auto': as the length unit has
it) and ``decimal_places`` (NULL: as many as the unit needs), which is how every
document reads today, so nothing changes on screen until someone chooses.

``user_settings(owner_id, chosen, updated_at)`` starts empty: the settings are in
browsers until each user's first visit, which moves them in.

Downgrade drops all three, and with them every choice made since.

Revision ID: 0040
Revises: 0039
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0040"
down_revision: str | None = "0039"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLES = ("parts", "assemblies")


def upgrade() -> None:
    for table in _TABLES:
        op.add_column(
            table,
            sa.Column(
                "mass_unit",
                sa.String(8),
                nullable=False,
                server_default=sa.text("'auto'"),
            ),
        )
        op.add_column(table, sa.Column("decimal_places", sa.Integer(), nullable=True))
    op.create_table(
        "user_settings",
        sa.Column("owner_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "chosen",
            sa.JSON().with_variant(postgresql.JSONB(), "postgresql"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )


def downgrade() -> None:
    op.drop_table("user_settings")
    for table in reversed(_TABLES):
        op.drop_column(table, "decimal_places")
        op.drop_column(table, "mass_unit")
