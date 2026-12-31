"""The stored half of :mod:`loft_wire.part_copies`: which parts are copies of which.

``parts.copied_from`` is written once, when "Make a copy here" makes the part. It
lists every part the copy comes from with the ids that part had, those of a copy's own
original too, so nothing is looked up through a part that may be deleted by then.
"""

import copy
import uuid
from collections.abc import Collection, Mapping
from typing import Any

from loft_wire.in_context import links_onto_shown
from loft_wire.part_copies import MAX_PART_COPIES, CopySource, PartCopy, PartFamily
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from documents import db
from documents.part_copy import TreeCopy


def copied_from(held: TreeCopy, design_id: uuid.UUID) -> dict[str, Any]:
    """What a copy of *held* made in *design_id* stores."""
    sources = [CopySource(part_id=held.source.id, ids=dict(held.mapping))]
    for older in (held.source.copied_from or {}).get("sources", []):
        ids = {
            theirs: held.mapping[own]
            for theirs, own in older["ids"].items()
            if own in held.mapping
        }
        sources.append(CopySource(part_id=older["part_id"], ids=ids))
    return {
        "design": str(design_id),
        "sources": [source.model_dump(mode="json") for source in sources],
    }


async def copies_shown(
    session: AsyncSession, assembly: db.Assembly, placed: Collection[uuid.UUID]
) -> list[PartCopy]:
    """The copies a reference to a component of *assembly*, which shows the parts
    *placed*, may have been picked on or from: those it shows, and those made in it
    that an undo put the original back for."""
    if not placed:
        return []
    rows = await session.execute(
        select(db.Part.id, db.Part.copied_from)
        .where(
            db.Part.owner_id == assembly.owner_id,
            db.Part.copied_from.is_not(None),
            or_(
                db.Part.id.in_(placed),
                db.Part.copied_from["design"].as_string() == str(assembly.id),
            ),
        )
        .order_by(db.Part.id)
    )
    shown = set(placed)
    found: list[tuple[bool, PartCopy]] = []
    for part_id, stored in rows.all():
        copy_ = PartCopy(part_id=part_id, sources=stored["sources"])
        if part_id in shown or any(s.part_id in shown for s in copy_.sources):
            found.append((part_id not in shown, copy_))
    found.sort(key=lambda item: item[0])
    return [copy_ for _, copy_ in found[:MAX_PART_COPIES]]


def params_onto_shown(
    held: TreeCopy,
    assembly_id: uuid.UUID,
    shown: Mapping[uuid.UUID, uuid.UUID],
    family: PartFamily,
) -> dict[uuid.UUID, Any]:
    """Feature id -> params, for each sketch of *held* with a link made in
    *assembly_id* that names its edge as another copy of the part has it: the link as
    it reads now. A duplicate of the design stores that, for it has no such copies."""
    out: dict[uuid.UUID, Any] = {}
    for feature in held.features:
        params = copy.deepcopy(feature.params)
        if links_onto_shown(params, assembly_id, shown, family):
            out[feature.id] = params
    return out
