"""Components held on a face of another one: the stored half (ONE-FILE slice 3).

The hold lives on the instance (:class:`loft_wire.component_hold.ComponentHold`).
Documents owns it:

- **Starting on a face** (:func:`start_hold`) makes one with a new component
  (:mod:`documents.components`), which nothing can depend on yet, so it closes no loop.
  The other way round is refused by the link check (:mod:`documents.in_context`): a part
  may not follow an edge of a component held on it.
- **A held component stands where its face is.** Moving or grounding it is refused
  (:func:`refuse_held`) until it is released, which leaves it where it stands. Removing
  the component it is held on does the same (:func:`let_go`).
- **The last good place** (:func:`write_places`): geometry finds the face in every
  evaluation and the gateway writes the places that changed here. Metadata, not an edit:
  no undo step, no ``doc_version`` bump, no ``updated_at`` move, the head history
  snapshot amended in place. So nothing is evaluated again for it.
"""

import uuid
from collections.abc import Collection, Sequence

from fastapi import APIRouter
from loft_wire.component_hold import (
    ComponentHold,
    ComponentStart,
    HoldPlaceResult,
    HoldPlaceWrite,
    same_hold,
    standing,
    start_place,
)
from loft_wire.placement import Placement
from py_kit import ValidationApiError, get_logger
from py_kit.db import SessionDep
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from documents import db
from documents.assembly_history import ASSEMBLY_HISTORY, ordered_instances
from documents.occurrences import OccurrenceWalk, mate_members
from documents.parts import Principal, get_owned_assembly

_logger = get_logger("documents.holds")

router = APIRouter(prefix="/api/v1/assemblies", tags=["assemblies"])


def hold_of(instance: db.Instance) -> ComponentHold | None:
    return (
        None if instance.hold is None else ComponentHold.model_validate(instance.hold)
    )


def refuse_held(instance: db.Instance) -> None:
    """A held component has one place: typed 422 for a write that gives it another."""
    if instance.hold is not None:
        raise ValidationApiError(
            f"{instance.name} is held on a face, so it cannot be moved or grounded. "
            "Release it first.",
            code="component_is_held",
            details={"instance_id": str(instance.id)},
        )


async def start_hold(
    session: AsyncSession,
    owner_id: uuid.UUID,
    assembly_id: uuid.UUID,
    start: ComponentStart,
) -> tuple[ComponentHold, Placement]:
    """The hold of a component started at *start*, and where that puts it."""
    parts = await OccurrenceWalk(session, owner_id).part_of(assembly_id)
    host = parts.get(start.face.instance_id)
    if host is None:
        raise ValidationApiError(
            "The face this component starts on is on no part of the assembly. Pick it "
            "again.",
            code="hold_host_unknown",
            details={"instance_id": str(start.face.instance_id)},
        )
    place = start_place(start.face.signature)
    hold = ComponentHold(face=start.face, host_part_id=host, place=place)
    return hold, standing(start.host_placement, place)


async def let_go(
    session: AsyncSession,
    owner_id: uuid.UUID,
    assembly_id: uuid.UUID,
    instances: Sequence[db.Instance],
    gone: Collection[uuid.UUID],
) -> None:
    """Release what is held on one of *gone*, or on a part inside it."""
    hosts = {
        row.id: uuid.UUID(row.hold["face"]["instance_id"])
        for row in instances
        if row.hold is not None and row.id not in gone
    }
    if not hosts:
        return
    members = await mate_members(session, owner_id, assembly_id, set(hosts.values()))
    for row in instances:
        member = members.get(hosts[row.id]) if row.id in hosts else None
        if member is not None and member.group_id in gone:
            row.hold = None
    await session.flush()


@router.post("/{assembly_id}/holds/places")
async def write_places(
    assembly_id: uuid.UUID,
    request: HoldPlaceWrite,
    owner_id: Principal,
    session: SessionDep,
) -> HoldPlaceResult:
    """Store held components' last good places, as metadata (module docstring). One that
    is no longer held exactly so is skipped."""
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    rows = {row.id: row for row in await ordered_instances(session, assembly_id)}
    written = 0
    for item in request.items:
        row = rows.get(item.instance_id)
        stored = None if row is None else hold_of(row)
        if row is None or stored is None or not same_hold(stored, item.hold):
            continue
        values = {
            "hold": item.hold.model_dump(mode="json"),
            "placement": item.placement.model_dump(mode="json"),
        }
        if values == {"hold": row.hold, "placement": row.placement}:
            continue
        await session.execute(
            update(db.Instance)
            .where(db.Instance.id == row.id)
            .values(**values, updated_at=db.Instance.updated_at)
            .execution_options(synchronize_session=False)
        )
        written += 1
    if written:
        session.expire_all()
        await session.refresh(assembly)
        await ASSEMBLY_HISTORY.amend_head(session, assembly)
    await session.commit()
    _logger.info(
        "hold_places_written",
        assembly_id=str(assembly_id),
        written=written,
        sent=len(request.items),
    )
    return HoldPlaceResult(written=written, skipped=len(request.items) - written)
