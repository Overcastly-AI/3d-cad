"""user_addons: each user's add-on switches, on for those who already use them

ADD-ONS. ``user_addons(owner_id, addon, enabled, updated_at)``: one row per
choice. No row reads as off, which is every new user's default.

The tools now behind an add-on were standard until this revision, so nobody may
lose one they use: every user who owns a part that holds a feature of an add-on
gets a row turning that add-on on. "Holds" is a ``custom`` row in the part's
feature tree as stored, suppressed or not; undo history and saved versions do
not count. The ids are written out here, not read from the plugin registry, so
this revision does the same thing whenever it is run.

``parts`` and ``features`` are read only. Downgrade drops the table and with it
every choice; upgrading again re-derives the rows from the parts.

Revision ID: 0039
Revises: 0038
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0039"
down_revision: str | None = "0038"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_JSON = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")

#: Add-on -> the plugins it held when it was made.
PLUGINS_OF: dict[str, tuple[str, ...]] = {
    "cabinets": ("loft.cabinets",),
    "construction": (
        "loft.ceiling",
        "loft.deck",
        "loft.door",
        "loft.floor",
        "loft.foundation",
        "loft.interior_wall",
        "loft.roof",
        "loft.slab",
        "loft.stair",
        "loft.timber_frame",
        "loft.wall",
        "loft.window",
    ),
    "twisted_prism": ("loft.twisted_prism",),
}


def upgrade() -> None:
    user_addons = op.create_table(
        "user_addons",
        sa.Column("owner_id", sa.Uuid(), primary_key=True),
        sa.Column("addon", sa.String(64), primary_key=True),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    parts = sa.table(
        "parts", sa.column("id", sa.Uuid()), sa.column("owner_id", sa.Uuid())
    )
    features = sa.table(
        "features",
        sa.column("part_id", sa.Uuid()),
        sa.column("type", sa.String()),
        sa.column("params", _JSON),
    )
    for addon, plugins in PLUGINS_OF.items():
        owners = (
            sa.select(parts.c.owner_id, sa.literal(addon), sa.true())
            .select_from(parts.join(features, features.c.part_id == parts.c.id))
            .where(
                features.c.type == "custom",
                features.c.params["plugin_id"].as_string().in_(plugins),
            )
            .distinct()
        )
        op.execute(
            user_addons.insert().from_select(["owner_id", "addon", "enabled"], owners)
        )


def downgrade() -> None:
    op.drop_table("user_addons")
