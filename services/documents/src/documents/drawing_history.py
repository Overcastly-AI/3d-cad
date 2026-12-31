"""Per-drawing undo/redo history: the drawing serializer over the ring core.

DRAW-NO-UNDO. The ring mechanics live once in
:mod:`documents.history_core`; this module contributes how a drawing's state is
serialized and restored, and :func:`save_edit`, the one way a drawing write
lands.

A snapshot holds the drawing's name and EVERY column of its sheets, views,
dimensions and annotations, read off the table definition rather than listed
here, so a column added later is snapshotted without touching this file. A
restore puts the rows back verbatim (same ids, order and timestamps); a column a
stored snapshot does not know yet takes the column's default.

One gesture is one step. Several gestures are more than one write (laying out
four views, turning the paper and re-placing the views): the first write records
the step and each following one passes ``same_step``, which rewrites that step
instead of adding another.
"""

import copy
import uuid
from datetime import datetime
from typing import Annotated, Any, cast

from fastapi import Query
from py_kit import ConflictError
from sqlalchemy import DateTime, Table, Uuid, delete, insert, null, select
from sqlalchemy.ext.asyncio import AsyncSession

from documents import db
from documents.history_core import DocumentHistory
from documents.parts import referenced_document_exists

#: ``?same_step=true`` on a write that continues the gesture the write before it
#: started (module docstring).
SameStep = Annotated[
    bool,
    Query(
        description="Fold this write into the previous undo step: the second and "
        "later writes of one gesture (laying out several views)."
    ),
]

_SHEETS = cast(Table, db.Sheet.__table__)
#: Child tables in insert order (a dimension names its view).
_CHILDREN: dict[str, Table] = {
    "views": cast(Table, db.View.__table__),
    "dimensions": cast(Table, db.Dimension.__table__),
    "annotations": cast(Table, db.Annotation.__table__),
}


def _dump(value: Any) -> Any:
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, datetime):
        return value.isoformat()
    return copy.deepcopy(value)


def _load(table: Table, row: dict[str, Any]) -> dict[str, Any]:
    """A snapshot row's insert values, typed back from JSON by the column."""
    values: dict[str, Any] = {}
    for column in table.columns:
        if column.name not in row:
            continue
        value = row[column.name]
        if value is None:
            value = null()  # a JSON column would store the JSON word instead
        elif isinstance(column.type, Uuid):
            value = uuid.UUID(value)
        elif isinstance(column.type, DateTime):
            value = datetime.fromisoformat(value)
        values[column.name] = value
    return values


async def _rows(session: AsyncSession, table: Table, where: Any) -> list[Any]:
    result = await session.execute(
        select(table).where(where).order_by(table.c.order_index, table.c.id)
    )
    return [
        {name: _dump(value) for name, value in row.items()} for row in result.mappings()
    ]


async def _serialize_state(
    session: AsyncSession, drawing: db.Drawing
) -> dict[str, Any]:
    """The drawing's full mutable state, verbatim and deterministically ordered."""
    await session.flush()
    sheets = await _rows(session, _SHEETS, _SHEETS.c.drawing_id == drawing.id)
    state: dict[str, Any] = {"name": drawing.name, "sheets": sheets}
    for key, table in _CHILDREN.items():
        state[key] = [
            row
            for sheet in sheets
            for row in await _rows(
                session, table, table.c.sheet_id == uuid.UUID(sheet["id"])
            )
        ]
    return state


async def _apply_state(
    session: AsyncSession, drawing: db.Drawing, state: dict[str, Any]
) -> None:
    """Replace the drawing's rows with the snapshot's, ids and timestamps kept."""
    sheet_ids = select(_SHEETS.c.id).where(_SHEETS.c.drawing_id == drawing.id)
    for table in reversed(_CHILDREN.values()):
        await session.execute(delete(table).where(table.c.sheet_id.in_(sheet_ids)))
    await session.execute(delete(_SHEETS).where(_SHEETS.c.drawing_id == drawing.id))
    for key, table in {"sheets": _SHEETS, **_CHILDREN}.items():
        for row in state[key]:
            await session.execute(insert(table).values(**_load(table, row)))
    drawing.name = state["name"]


def _make_snapshot(
    drawing_id: uuid.UUID, seq: int, state: dict[str, Any]
) -> db.DrawingSnapshot:
    return db.DrawingSnapshot(drawing_id=drawing_id, seq=seq, state=state)


#: The drawing's history store.
DRAWING_HISTORY = DocumentHistory[db.Drawing](
    kind="drawing",
    snapshot_model=db.DrawingSnapshot,
    scope_id=db.DrawingSnapshot.drawing_id,
    seq=db.DrawingSnapshot.seq,
    state=db.DrawingSnapshot.state,
    serialize=_serialize_state,
    apply_state=_apply_state,
    make_snapshot=_make_snapshot,
)


async def save_edit(
    session: AsyncSession,
    drawing: db.Drawing,
    baseline: dict[str, Any] | None,
    *,
    same_step: bool = False,
) -> None:
    """Bump the version, record the undo step and commit: how every edit lands.

    ``baseline`` is :meth:`DocumentHistory.baseline_state`, read before the edit.
    ``same_step`` rewrites the newest step; with a redo tail (the write before
    was an undo) or no history yet there is no step to fold into, so it records
    its own.
    """
    drawing.doc_version += 1
    _, can_redo = await DRAWING_HISTORY.availability(session, drawing)
    can_undo = drawing.history_cursor is not None and drawing.history_cursor > 0
    if same_step and can_undo and not can_redo:
        await DRAWING_HISTORY.amend_head(session, drawing)
    else:
        await DRAWING_HISTORY.record(session, drawing, baseline)
    await session.commit()


async def reject_dangling_sources(
    session: AsyncSession, owner_id: uuid.UUID, drawing: db.Drawing
) -> None:
    """A restored view must still have its part or assembly → 409.

    Deleting a part checks live views only, never history, so an undo can bring
    back a view of a part deleted since. Rolls back, leaving the drawing and its
    history as they were.
    """
    views = _CHILDREN["views"]
    rows = await session.execute(
        select(views.c.id, views.c.ref_document_id, views.c.ref_document_kind)
        .join(_SHEETS, _SHEETS.c.id == views.c.sheet_id)
        .where(_SHEETS.c.drawing_id == drawing.id)
        .order_by(views.c.ref_document_id)  # the order a delete locks parts in
    )
    checked: set[uuid.UUID] = set()
    for view_id, ref_id, ref_kind in rows.all():
        if ref_id in checked:
            continue
        checked.add(ref_id)
        if not await referenced_document_exists(session, owner_id, ref_id, ref_kind):
            await session.rollback()
            raise ConflictError(
                "This step would bring back a view of a document that has been "
                "deleted.",
                code="drawing_restore_conflict",
                details={
                    "reason": "ref_document_not_found",
                    "view_id": str(view_id),
                    "ref_document_id": str(ref_id),
                    "ref_document_kind": ref_kind,
                },
            )
