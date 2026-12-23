"""Which parts are library fasteners (FASTENER-LIBRARY, RESEARCH §34).

A fastener part is recognised by what it holds: exactly one feature, the
``loft.fastener`` one. Nothing is stored beside the tree, so a copy, a
version restore or a shared ``.loft`` file is a fastener wherever it lands,
and a part someone cut a flat on is not one any more.
"""

import uuid
from collections.abc import Collection, Sequence

from loft_wire.fasteners import (
    FASTENER_PLUGIN_ID,
    FastenerInfo,
    fastener_info,
    spec_of_inputs,
)
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import Select

from documents import db


def fastener_of(features: Sequence[db.Feature]) -> FastenerInfo | None:
    """The library fastener a part with this whole tree is, or None."""
    if len(features) != 1:
        return None
    (row,) = features
    if row.type != "custom" or row.suppressed:
        return None
    if row.params.get("plugin_id") != FASTENER_PLUGIN_ID:
        return None
    spec = spec_of_inputs(row.params.get("inputs") or {})
    return None if spec is None else fastener_info(spec)


def fastener_features() -> Select[tuple[db.Feature]]:
    """Every ``loft.fastener`` feature (narrow it by part or owner)."""
    return select(db.Feature).where(
        db.Feature.type == "custom",
        db.Feature.params["plugin_id"].as_string() == FASTENER_PLUGIN_ID,
    )


async def fasteners_of(
    session: AsyncSession, part_ids: Collection[uuid.UUID]
) -> dict[uuid.UUID, FastenerInfo]:
    """The library fasteners among *part_ids*."""
    if not part_ids:
        return {}
    rows = (
        await session.scalars(
            fastener_features().where(db.Feature.part_id.in_(part_ids))
        )
    ).all()
    if not rows:
        return {}
    counts = await session.execute(
        select(db.Feature.part_id, func.count())
        .where(db.Feature.part_id.in_({row.part_id for row in rows}))
        .group_by(db.Feature.part_id)
    )
    alone = {part_id for part_id, count in counts.all() if count == 1}
    infos = {row.part_id: fastener_of([row]) for row in rows if row.part_id in alone}
    return {part_id: info for part_id, info in infos.items() if info is not None}
