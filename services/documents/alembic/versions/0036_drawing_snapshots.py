"""drawing_snapshots: bounded undo/redo ring + drawings.history_cursor

DRAW-NO-UNDO: the drawing sibling of 0007's
assembly ring, same mechanism (``documents.history_core``). Each drawing edit
appends the drawing's full state (name, sheets, views, dimensions, annotations)
in the same transaction; undo/redo restore an adjacent snapshot verbatim.

``drawings.history_cursor`` is NULL until the first recorded edit, so no
existing row is rewritten. Downgrade drops the history only; every drawing keeps
its current state.

Revision ID: 0036
Revises: 0035
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0036"
down_revision: str | None = "0035"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "drawing_snapshots",
        sa.Column("drawing_id", sa.Uuid(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False),
        sa.Column("state", postgresql.JSONB(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["drawing_id"],
            ["drawings.id"],
            ondelete="CASCADE",
            name="fk_drawing_snapshots_drawing",
        ),
        sa.PrimaryKeyConstraint("drawing_id", "seq", name="pk_drawing_snapshots"),
    )
    op.add_column(
        "drawings", sa.Column("history_cursor", sa.BigInteger(), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("drawings", "history_cursor")
    op.drop_table("drawing_snapshots")
