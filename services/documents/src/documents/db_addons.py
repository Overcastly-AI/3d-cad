"""``user_addons``: which add-ons each user turned on or off (migration 0039).

Its own module because :mod:`documents.db` is at the file-size limit.
"""

import uuid
from datetime import datetime

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from documents.db import Base


class UserAddon(Base):
    """One user's switch for one add-on. No row: never chosen, which reads as
    off. ``owner_id`` is the gateway's user id, as on ``parts``. ``addon`` is a
    manifest's add-on id; one no plugin names any more is kept and ignored."""

    __tablename__ = "user_addons"

    owner_id: Mapped[uuid.UUID] = mapped_column(sa.Uuid(), primary_key=True)
    addon: Mapped[str] = mapped_column(sa.String(64), primary_key=True)
    enabled: Mapped[bool] = mapped_column(sa.Boolean(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
    )
