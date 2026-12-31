"""``user_materials``: each user's own materials (migration 0044)."""

import uuid
from datetime import datetime

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from documents.db import Base


class UserMaterialRow(Base):
    """One material of one user. The key is the pair: a material saved from
    another account's document keeps its id, so the two stay the same one."""

    __tablename__ = "user_materials"

    owner_id: Mapped[uuid.UUID] = mapped_column(sa.Uuid(), primary_key=True)
    id: Mapped[uuid.UUID] = mapped_column(sa.Uuid(), primary_key=True)
    name: Mapped[str] = mapped_column(sa.String(80), nullable=False)
    #: The density as typed, and what that comes to.
    density_text: Mapped[str] = mapped_column(sa.String(20), nullable=False)
    density_unit: Mapped[str] = mapped_column(sa.String(8), nullable=False)
    density_kg_m3: Mapped[float] = mapped_column(sa.Float(), nullable=False)
    look: Mapped[str] = mapped_column(sa.String(64), nullable=False)
    source_text: Mapped[str] = mapped_column(sa.String(200), nullable=False)
    version: Mapped[int] = mapped_column(sa.Integer(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
    )


#: One name per account, whatever its capitals: "7075 bar" is "7075 Bar".
sa.Index(
    "uq_user_materials_name",
    UserMaterialRow.owner_id,
    sa.func.lower(UserMaterialRow.name),
    unique=True,
)
