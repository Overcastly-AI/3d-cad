"""Removing instances from an assembly, with what cannot stand without them.

One instance or five hundred, the work is the same few statements: each table
is read once, the rows go together, and what is left is renumbered once. The
result is what removing them one by one gives, whatever the order.

No kernel import (CLAUDE.md boundaries).
"""

import uuid
from collections.abc import Collection, Sequence

from loft_wire.assemblies import Mate, mate_instance_ids
from pydantic import TypeAdapter
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from documents import db
from documents.assembly_history import ordered_instances, ordered_mates
from documents.holds import let_go
from documents.mirror_rows import cascade_mirrors_on_instance_delete
from documents.occurrences import mate_members
from documents.pattern_rows import cascade_instance_delete

_MATES: TypeAdapter[Mate] = TypeAdapter(Mate)


async def _renumber(
    session: AsyncSession,
    model: type[db.Instance] | type[db.Mate],
    kept: Sequence[db.Instance] | Sequence[db.Mate],
) -> None:
    """Close the gaps between the *kept* rows, which are in order.

    Ascending, so no row takes a place that is still taken: legal under
    IMMEDIATE unique checking. Sent to the database as one batch.
    """
    moved = [
        {"id": row.id, "order_index": index}
        for index, row in enumerate(kept)
        if row.order_index != index
    ]
    if moved:
        await session.execute(update(model), moved)


async def remove_instances(
    session: AsyncSession,
    owner_id: uuid.UUID,
    assembly_id: uuid.UUID,
    instance_ids: Collection[uuid.UUID],
) -> None:
    """Delete these instances of *assembly_id*, renumbering dense.

    With them go the mates that name one, or a part inside one that is a
    sub-assembly (§1.2 graph integrity: a mate is an edge, meaningless without
    both its ends). They leave the seeds of patterns and mirrors, and one left
    without seeds, or that reads geometry from them, goes too (ASM-A3). A component
    held on one of them is let go where it stands (:mod:`documents.holds`).
    """
    gone = set(instance_ids)
    await session.flush()
    mates = await ordered_mates(session, assembly_id)
    named_by = {
        mate.id: mate_instance_ids(_MATES.validate_python(mate.params))
        for mate in mates
    }
    members = await mate_members(
        session,
        owner_id,
        assembly_id,
        {i for named in named_by.values() for i in named},
    )

    def loses_an_end(mate: db.Mate) -> bool:
        return any(
            (member := members.get(i)) is not None and member.group_id in gone
            for i in named_by[mate.id]
        )

    lost = [mate for mate in mates if loses_an_end(mate)]
    if lost:
        await session.execute(
            delete(db.Mate).where(db.Mate.id.in_([m.id for m in lost]))
        )
        await _renumber(session, db.Mate, [m for m in mates if not loses_an_end(m)])

    # Before the instances go, while a part inside one can still be traced to it.
    await cascade_instance_delete(session, owner_id, assembly_id, gone)
    await cascade_mirrors_on_instance_delete(session, owner_id, assembly_id, gone)

    instances = await ordered_instances(session, assembly_id)
    await let_go(session, owner_id, assembly_id, instances, gone)
    await session.execute(
        delete(db.Instance).where(
            db.Instance.assembly_id == assembly_id, db.Instance.id.in_(gone)
        )
    )
    await _renumber(session, db.Instance, [i for i in instances if i.id not in gone])
