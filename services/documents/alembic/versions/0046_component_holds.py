"""a component held on a face of another one

``instances`` gains ``hold``: the face a component is held on and its last good place
there (:mod:`loft_wire.component_hold`). Every row there is stays NULL: free, or moved
by its joints, as before.

Downgrade drops the column and lets go of every held component. Each stays in its
``placement``, which is where it last stood in the assembly. The ``hold`` inside saved
undo steps goes too: the code before this migration would not read it, but an upgrade
after it must not bring half of them back.

Revision ID: 0046
Revises: 0045
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0046"
down_revision: str | None = "0045"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("instances", sa.Column("hold", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.execute(
        sa.text(
            """
            UPDATE assembly_snapshots
            SET state = jsonb_set(state, '{instances}', (
                SELECT jsonb_agg(row - 'hold' ORDER BY at)
                FROM jsonb_array_elements(state->'instances')
                    WITH ORDINALITY AS rows(row, at)
            ))
            WHERE jsonb_path_exists(state, '$.instances[*].hold')
            """
        )
    )
    op.drop_column("instances", "hold")
