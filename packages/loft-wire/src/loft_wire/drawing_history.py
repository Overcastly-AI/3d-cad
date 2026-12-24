"""Undo/redo wire pieces of a drawing (DRAW-NO-UNDO).

Split out of :mod:`loft_wire.drawings` (FILE-SIZE-RATCHET) and re-exported from
there. Undo/redo of a drawing work exactly as an assembly's (UR3): server-side
snapshots restored verbatim, one optimistic-concurrency counter, and a clean
no-op at either end of the history.
"""

from pydantic import BaseModel, Field


class DrawingHistoryState(BaseModel):
    """Whether a drawing can step back / forward, on every drawing read."""

    can_undo: bool = Field(
        default=False,
        description="True when an earlier history snapshot exists to restore",
    )
    can_redo: bool = Field(
        default=False,
        description="True when a later history snapshot exists to restore",
    )


class DrawingUndoRedoRequest(BaseModel):
    """Restore the adjacent drawing history snapshot.

    Undo/redo ARE document edits: each bumps ``doc_version`` under the same
    guard as every other drawing write (stale → 422 ``stale_drawing_version``),
    and the response is the restored tree with every id preserved verbatim. At
    a boundary the op is a clean no-op: 200 with the current tree.
    """

    expected_version: int = Field(
        ge=0, description="Optimistic-concurrency guard (design §2.1)"
    )
