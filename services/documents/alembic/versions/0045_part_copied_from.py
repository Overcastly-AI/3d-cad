"""what a design's copy of a linked part was copied from

``parts`` gains ``copied_from``: for a part made by "Make a copy here", the design it
was made in, and the ids the parts it comes from had (:mod:`documents.part_copies`).
Every row there is stays NULL.

Downgrade drops the column. No part, joint or drawing is lost, but a sketch or a
drawing that names a face of such a copy by the original's ids no longer finds it.

Revision ID: 0045
Revises: 0044
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0045"
down_revision: str | None = "0044"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("parts", sa.Column("copied_from", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("parts", "copied_from")
