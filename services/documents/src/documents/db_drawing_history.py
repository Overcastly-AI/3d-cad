"""The drawing undo/redo snapshot table (migration 0034).

Import :class:`DrawingSnapshot` from :mod:`documents.db`, which registers it on
``Base.metadata`` with every other table.
"""

import uuid
from datetime import UTC, datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Mapped, mapped_column

from documents.db import Base


def _utcnow() -> datetime:
    return datetime.now(UTC)


class DrawingSnapshot(Base):
    """One entry of a drawing's bounded undo/redo history.

    The drawing sibling of :class:`documents.db.AssemblySnapshot`, over the same
    ring (:mod:`documents.history_core`). ``state`` is the drawing's name plus
    every sheet, view, dimension and annotation row, every column verbatim.
    ``seq`` is per-drawing, monotonic and contiguous in the retained window.
    """

    __tablename__ = "drawing_snapshots"

    drawing_id: Mapped[uuid.UUID] = mapped_column(
        sa.Uuid(),
        sa.ForeignKey("drawings.id", ondelete="CASCADE"),
        primary_key=True,
    )
    seq: Mapped[int] = mapped_column(sa.BigInteger(), primary_key=True)
    state: Mapped[dict[str, Any]] = mapped_column(
        sa.JSON().with_variant(postgresql.JSONB(), "postgresql"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True),
        nullable=False,
        default=_utcnow,
        server_default=sa.text("now()"),
    )
