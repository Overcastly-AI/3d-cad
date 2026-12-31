"""The parts a design owns (docs/design/one-file): reading them, by design.

An own part's row outlives its component: deleting the component takes the part
out of the design, and the row stays for the undo that brings it back whole. So
"the parts of a design" is two questions, and each caller says which it asks:
:func:`own_parts` is every row, :func:`placed_own_parts` those a component shows.
The rows go when the design is deleted.

LOCK ORDER, for every writer that holds more than one of these (PostgreSQL):

1. the design (assembly) row, or the drawing's;
2. the owner's advisory lock (``assemblies.serialize_owner_writes``);
3. part rows, in id order: the design's own (:func:`own_parts`) or, shared, those
   a reference is made to (``parts.referenced_document_exists``).

A writer of one part (a feature save, a parameter, a version, a delete) starts at
3 and never goes back for the design. PostgreSQL does it for the writer: once the
part's row is written twice in a transaction, it checks ``design_id`` with a KEY
SHARE lock on the design. So the design is locked FOR NO KEY UPDATE
(``key_share=True``), which keeps other writers of it out and lets that check
through. A plain FOR UPDATE there deadlocks with every feature save. Deleting the
design does need the full lock; it holds every own part by then, so no save is
left that could want the design.
"""

import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from documents import db


async def own_parts(
    session: AsyncSession, assembly_id: uuid.UUID, *, for_update: bool = False
) -> list[db.Part]:
    """Every part of the design, placed or kept for its undo, in id order (the
    order every writer that locks several parts takes them in)."""
    query = select(db.Part).where(db.Part.design_id == assembly_id).order_by(db.Part.id)
    if for_update:
        query = query.with_for_update().execution_options(populate_existing=True)
    return list((await session.execute(query)).scalars())


async def placed_own_parts(
    session: AsyncSession, assembly_id: uuid.UUID
) -> list[db.Part]:
    """The design's own parts that a component of it shows, by name."""
    placed = select(db.Instance.ref_document_id).where(
        db.Instance.assembly_id == assembly_id,
        db.Instance.ref_document_kind == "part",
    )
    rows = await session.execute(
        select(db.Part)
        .where(db.Part.design_id == assembly_id, db.Part.id.in_(placed))
        .order_by(db.Part.name, db.Part.id)
    )
    return list(rows.scalars())


async def component_counts(
    session: AsyncSession, owner_id: uuid.UUID
) -> dict[uuid.UUID, tuple[int, int]]:
    """``assembly id -> (components, how many of them are linked)`` for the
    owner's assemblies that hold any, in one query."""
    rows = await session.execute(
        select(db.Instance.assembly_id, func.count(), func.count(db.Part.id))
        .join(db.Assembly, db.Assembly.id == db.Instance.assembly_id)
        .outerjoin(
            db.Part,
            (db.Part.id == db.Instance.ref_document_id)
            & (db.Part.design_id == db.Instance.assembly_id),
        )
        .where(db.Assembly.owner_id == owner_id)
        .group_by(db.Instance.assembly_id)
    )
    return {row_id: (total, total - own) for row_id, total, own in rows.all()}
