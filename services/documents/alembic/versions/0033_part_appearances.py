"""parts: the bodies' appearances

APPEARANCE (docs/reference-parts/benchmark-2026-12.md, item 11).
``parts.appearances`` JSONB NULL holds the part's
``[{base_feature_id, finish, color}]`` body appearances
(:class:`loft_wire.appearances.BodyAppearance`). NULL is "every body in the
default grey", which every existing part reads as, so no row is rewritten.

Additive only. Downgrade drops the column, and with it every appearance;
export the parts as ``.loft`` first if those must be kept.

Revision ID: 0033
Revises: 0032
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0033"
down_revision: str | None = "0032"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_JSON = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def upgrade() -> None:
    op.add_column("parts", sa.Column("appearances", _JSON, nullable=True))


def downgrade() -> None:
    op.drop_column("parts", "appearances")
