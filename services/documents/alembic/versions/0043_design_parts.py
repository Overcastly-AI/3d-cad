"""parts and assemblies that belong to a design

``parts`` and ``assemblies`` gain ``design_id``: the assembly that owns the row,
or NULL. Every row there is stays NULL, so nothing changes until someone makes a
component inside an assembly. The two name rules of each table count only rows
without one, an owned row is in no folder, and a design cannot be deleted from
under its rows.

Downgrade deletes nothing: an owned row becomes an ordinary, unfiled one. Where
its name is taken there, it gains its id in brackets, "Leaf (<id>)"; the parts a
design had let go of (kept for its undo) come back into the list as well.

Revision ID: 0043
Revises: 0042
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0043"
down_revision: str | None = "0042"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLES = ("parts", "assemblies")


def _name_rules(table: str, extra: str) -> None:
    """The pair of partial unique indexes of ``documents.db``, for rows *extra*."""
    for name, columns, filed in (
        (f"uq_{table}_folder_name", ["owner_id", "folder_id", "name"], "IS NOT NULL"),
        (f"uq_{table}_unfiled_name", ["owner_id", "name"], "IS NULL"),
    ):
        op.drop_index(name, table_name=table)
        op.create_index(
            name,
            table,
            columns,
            unique=True,
            postgresql_where=sa.text(f"folder_id {filed}{extra}"),
        )


def upgrade() -> None:
    for table in _TABLES:
        op.add_column(
            table,
            sa.Column(
                "design_id",
                sa.Uuid(),
                sa.ForeignKey("assemblies.id", name=f"{table}_design_id_fkey"),
                nullable=True,
            ),
        )
        op.create_check_constraint(
            f"ck_{table}_design_unfiled",
            table,
            "design_id IS NULL OR folder_id IS NULL",
        )
        op.create_index(
            f"ix_{table}_design",
            table,
            ["design_id"],
            postgresql_where=sa.text("design_id IS NOT NULL"),
        )
        _name_rules(table, " AND design_id IS NULL")


def downgrade() -> None:
    for table in reversed(_TABLES):
        # A name is taken by an ordinary unfiled row, or by an older owned one.
        # 200 characters at most: the id in brackets needs 39.
        op.execute(
            f"""
            WITH named AS (
                SELECT id, design_id, row_number() OVER (
                    PARTITION BY owner_id, name
                    ORDER BY (design_id IS NOT NULL), created_at, id
                ) AS place
                FROM {table} WHERE folder_id IS NULL
            )
            UPDATE {table} AS mine
            SET name = rtrim(left(mine.name, 161)) || ' (' || mine.id || ')'
            FROM named
            WHERE named.id = mine.id AND named.place > 1
              AND named.design_id IS NOT NULL
            """
        )
        op.drop_index(f"ix_{table}_design", table_name=table)
        op.drop_constraint(f"ck_{table}_design_unfiled", table, type_="check")
        _name_rules(table, "")
        op.drop_column(table, "design_id")
