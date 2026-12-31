"""``user_settings``: each user's own settings (migration 0040)."""

import uuid
from datetime import datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Mapped, mapped_column

from documents.db import Base


class UserSettingsRow(Base):
    """What one user has chosen: only the settings they set, so a default that
    changes reaches everyone who left it alone. No row: nothing was ever chosen,
    which is when a browser's older settings may move in."""

    __tablename__ = "user_settings"

    owner_id: Mapped[uuid.UUID] = mapped_column(sa.Uuid(), primary_key=True)
    chosen: Mapped[dict[str, Any]] = mapped_column(
        sa.JSON().with_variant(postgresql.JSONB(), "postgresql"), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
    )
