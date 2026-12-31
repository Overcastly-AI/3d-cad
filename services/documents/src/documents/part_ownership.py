"""Whose a part is, across undo: the design's own, or a part of its own.

:mod:`documents.part_moves` takes a part out of a design. Whose it is belongs to the
part's row and not to the design's snapshots, so the step that saved it out notes that
(:data:`SAVED_OUT`), and :func:`cross_back` acts on the note when the step is undone or
redone. A step from before there were notes has none, and leaves every part where it is.

Undoing a save takes the part back with everything done to it since, unless another
assembly shows it by then: deleting the design would take the part from under that one.
So it stays a part of its own, the rest of the step is undone, and the undo says so.

Locks are taken in the order :mod:`documents.own_parts` states.
"""

import uuid
from collections.abc import Mapping
from typing import Any, TypedDict, cast

from py_kit import ConflictError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from documents import db
from documents.assembly_history import ordered_instances
from documents.history_core import Direction

#: The note a save leaves on its undo step.
SAVED_OUT = "saved_out"


class SavedOut(TypedDict):
    """What a save did: to undo it, and to do it again."""

    part_id: str
    #: What the design called the part.
    was: str
    name: str
    folder_id: str | None


def _name_taken(name: str) -> ConflictError:
    return ConflictError(
        f"There is already a part named {name} there. Use another name, or rename "
        "that part first.",
        code="part_name_taken",
    )


async def file_part(
    session: AsyncSession, part: db.Part, name: str, folder_id: uuid.UUID | None
) -> None:
    """Make *part* a part of its own. The caller holds its row."""
    part.design_id = None
    part.folder_id = folder_id
    # Its name in Parts is a file's, not an edit of the part: a feature being saved in
    # it right now still lands.
    part.name = name
    try:
        await session.flush()
    except IntegrityError:
        await session.rollback()
        raise _name_taken(name) from None


async def hold_parts(
    session: AsyncSession, assembly_id: uuid.UUID, note: Mapping[str, Any]
) -> None:
    """Lock every part an undo or redo reads or writes, once, in id order: those the
    restored components show, the design's own, and the one a save took out."""
    wanted = set(
        await session.scalars(
            select(db.Part.id).where(db.Part.design_id == assembly_id)
        )
    )
    wanted |= {
        row.ref_document_id
        for row in await ordered_instances(session, assembly_id)
        if row.ref_document_kind == "part"
    }
    saved = cast(SavedOut | None, note.get(SAVED_OUT))
    if saved is not None:
        wanted.add(uuid.UUID(saved["part_id"]))
    if wanted:
        await session.execute(
            select(db.Part)
            .where(db.Part.id.in_(wanted))
            .order_by(db.Part.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )


async def _users(
    session: AsyncSession, part: db.Part, assembly_id: uuid.UUID
) -> list[str]:
    """The names of the other assemblies that show *part*."""
    rows = await session.scalars(
        select(db.Assembly.name)
        .join(db.Instance, db.Instance.assembly_id == db.Assembly.id)
        .where(
            db.Instance.ref_document_id == part.id,
            db.Assembly.id != assembly_id,
            db.Assembly.owner_id == part.owner_id,
        )
        .distinct()
        .order_by(db.Assembly.name)
    )
    return list(rows)


async def cross_back(
    session: AsyncSession,
    assembly: db.Assembly,
    note: Mapping[str, Any],
    direction: Direction,
) -> str | None:
    """Take a saved part back into the design, or save it out again, when the step gone
    over (its *note*) was a save. What could not be done, in a sentence, if anything.

    The caller holds the design and :func:`hold_parts`.
    """
    saved = cast(SavedOut | None, note.get(SAVED_OUT))
    if saved is None:
        return None
    part = await session.get(db.Part, uuid.UUID(saved["part_id"]))
    if part is None or part.owner_id != assembly.owner_id:
        return None  # deleted since; no component of the restored step shows it
    if direction == "redo":
        if part.design_id != assembly.id:
            return None  # the undo left it out: it is a part of its own already
        folder_id = (
            None if saved["folder_id"] is None else uuid.UUID(saved["folder_id"])
        )
        if folder_id is not None and await session.get(db.Folder, folder_id) is None:
            folder_id = None
        await file_part(session, part, saved["name"], folder_id)
        return None
    if part.design_id is not None:
        return None
    users = await _users(session, part, assembly.id)
    if users:
        others = len(users) - 1
        named = users[0] + (
            f" and {others} other{'s' if others > 1 else ''}" if others else ""
        )
        verb = "use" if others else "uses"
        return f"{part.name} stays its own part: {named} {verb} it."
    part.folder_id = None
    part.design_id = assembly.id
    part.name = saved["was"]
    await session.flush()
    return None
