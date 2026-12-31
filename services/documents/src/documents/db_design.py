"""What belongs to a design (documents migrations 0043 and 0045, docs/design/one-file).

A design is an assembly that owns parts of its own. An owned row's
``design_id`` is the assembly it belongs to; an ordinary part or assembly has
none. An owned row is reached through its design: no list shows it, no name rule
counts it, and it is in no folder. Its own module because :mod:`documents.db` is
at the file-size limit.
"""

import uuid
from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Mapped, mapped_column

#: Appended to the name rules' conditions: they count ordinary rows only.
ORDINARY = " AND design_id IS NULL"


class InDesign:
    """The column ``parts`` and ``assemblies`` share."""

    #: The assembly this row belongs to, or NULL for a document of its own. The
    #: foreign key refuses to delete a design from under its parts: whoever
    #: deletes one deletes them first (:mod:`documents.own_parts`).
    design_id: Mapped[uuid.UUID | None] = mapped_column(
        sa.Uuid(), sa.ForeignKey("assemblies.id"), nullable=True
    )


class DesignPart(InDesign):
    """And the one only ``parts`` has."""

    #: ``{"design": id, "sources": [{"part_id": id, "ids": {theirs: this part's}}]}``:
    #: where the copy was made, and every part it comes from, itself or through other
    #: copies (:mod:`documents.part_copies`). Fixed when it is made. NULL: no such copy.
    copied_from: Mapped[dict[str, Any] | None] = mapped_column(
        sa.JSON().with_variant(postgresql.JSONB(), "postgresql")
    )


def design_table_args(table: str) -> tuple[sa.Index, sa.CheckConstraint]:
    """The lookup of a design's rows, and "an owned row is in no folder"."""
    owned = sa.text("design_id IS NOT NULL")
    return (
        sa.Index(
            f"ix_{table}_design",
            "design_id",
            sqlite_where=owned,
            postgresql_where=owned,
        ),
        sa.CheckConstraint(
            "design_id IS NULL OR folder_id IS NULL", name=f"ck_{table}_design_unfiled"
        ),
    )
