"""``POST /api/v1/drawings/{id}/undo`` and ``/redo``.

Its own module because :mod:`documents.drawings` is at the file-size limit; it
adds these two routes to that module's prefix.
"""

import uuid

from fastapi import APIRouter
from loft_wire.drawings import DrawingTreeResponse, DrawingUndoRedoRequest
from py_kit import ConflictError
from py_kit.db import SessionDep
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from documents.drawing_history import DRAWING_HISTORY, reject_dangling_sources
from documents.drawings import ensure_fresh, tree_response
from documents.history_core import Direction
from documents.parts import Principal, get_owned_drawing

router = APIRouter(prefix="/api/v1/drawings", tags=["drawings"])


async def _restore_history_step(
    drawing_id: uuid.UUID,
    request: DrawingUndoRedoRequest,
    owner_id: uuid.UUID,
    session: AsyncSession,
    direction: Direction,
) -> DrawingTreeResponse:
    """The drawing sibling of ``documents.assemblies``' undo/redo body: a stale
    version is a 422, a boundary a clean no-op, a deleted source document a 409."""
    drawing = await get_owned_drawing(session, owner_id, drawing_id, for_update=True)
    ensure_fresh(drawing, request.expected_version)
    if await DRAWING_HISTORY.restore_adjacent(session, drawing, direction):
        try:
            await reject_dangling_sources(session, owner_id, drawing)
            drawing.doc_version += 1
            await session.commit()
        except IntegrityError:
            await session.rollback()
            raise ConflictError(
                "This step would restore a drawing name that is now taken.",
                code="drawing_name_taken",
            ) from None
    return await tree_response(session, drawing)


@router.post("/{drawing_id}/undo")
async def undo(
    drawing_id: uuid.UUID,
    request: DrawingUndoRedoRequest,
    owner_id: Principal,
    session: SessionDep,
) -> DrawingTreeResponse:
    """Restore the previous history snapshot verbatim; a no-op at the baseline."""
    return await _restore_history_step(drawing_id, request, owner_id, session, "undo")


@router.post("/{drawing_id}/redo")
async def redo(
    drawing_id: uuid.UUID,
    request: DrawingUndoRedoRequest,
    owner_id: Principal,
    session: SessionDep,
) -> DrawingTreeResponse:
    """Restore the next history snapshot verbatim; a no-op at the top."""
    return await _restore_history_step(drawing_id, request, owner_id, session, "redo")
