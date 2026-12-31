"""a user's own materials

``user_materials``: name, density (as typed, and in kg/m^3) and look, by owner.
A document keeps its own copy of the ones it uses, in ``parts.materials``, so
nothing refers to this table.

Downgrade drops it; what parts are made of stays with the parts.

Revision ID: 0044
Revises: 0043
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0044"
down_revision: str | None = "0043"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "user_materials",
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("density_text", sa.String(20), nullable=False),
        sa.Column("density_unit", sa.String(8), nullable=False),
        sa.Column("density_kg_m3", sa.Float(), nullable=False),
        sa.Column("look", sa.String(64), nullable=False),
        sa.Column("source_text", sa.String(200), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.PrimaryKeyConstraint("owner_id", "id", name="user_materials_pkey"),
    )
    op.create_index(
        "uq_user_materials_name",
        "user_materials",
        ["owner_id", sa.text("lower(name)")],
        unique=True,
    )


def downgrade() -> None:
    op.drop_table("user_materials")
