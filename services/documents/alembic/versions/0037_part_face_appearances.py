"""parts: the appearances of single faces

APPEARANCE-PER-FACE. ``parts.face_appearances`` JSONB NULL holds the part's
``[{base_feature_id, topo_name, digests, finish, color}]`` coloured faces
(:class:`loft_wire.face_appearances.FaceAppearance`). NULL is "no face has a
colour of its own", which every existing part reads as, so no row is rewritten.

Additive only. Downgrade drops the column, and with it every face colour;
export the parts as ``.loft`` first if those must be kept.

Revision ID: 0037
Revises: 0036
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0037"
down_revision: str | None = "0036"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_JSON = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def upgrade() -> None:
    op.add_column("parts", sa.Column("face_appearances", _JSON, nullable=True))


def downgrade() -> None:
    op.drop_column("parts", "face_appearances")
