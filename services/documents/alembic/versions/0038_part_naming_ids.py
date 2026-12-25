"""parts: the ids a copy's faces are named with

DUPLICATE-NESTED-UUIDS. ``parts.naming_ids`` JSONB NULL maps each feature (or
generated member) of a COPY to the id it had when its faces were first named, so
the digests inside the names of its picked faces and edges still match
(:mod:`documents.id_remap`). NULL is "not a copy", which every existing part
reads as and evaluates as before, so no row is rewritten.

Additive only. Downgrade drops the column: a copy whose picks hold such digests
then finds them by geometry alone, and can lose one at its next edit.

Revision ID: 0038
Revises: 0037
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0038"
down_revision: str | None = "0037"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_JSON = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def upgrade() -> None:
    op.add_column("parts", sa.Column("naming_ids", _JSON, nullable=True))


def downgrade() -> None:
    op.drop_column("parts", "naming_ids")
