/**
 * Changing a stored dimension: its form, a tolerance off its menu, a move, a
 * confirmed reference. The write sends the whole dimension, so each says which
 * part of it is its own, and builds on the dimension as it is by then.
 */
import {
  type DimensionParams,
  type DrawingTreeResponse,
  fetchDrawing,
  updateDimension,
} from "../../api/drawings";
import { dimensionIn } from "../../drawing/editOf";
import { changedMeanwhile } from "../../lib/saveEdit";
import {
  type Basis,
  ChangedElsewhereError,
  holdsSent,
  saveOver,
} from "../../lib/saveOver";
import type { DrawingNow } from "./useDrawingWrites";

export interface DimensionChange {
  /** The dimension the change was made on. */
  basis: Basis<DimensionParams>;
  edit: (now: DimensionParams) => DimensionParams;
  /** Whether what this change replaces is no longer what it was made on. */
  changed: (opened: DimensionParams, now: DimensionParams) => boolean;
}

export const changeDimension =
  (drawingId: string, id: string, { basis, edit, changed }: DimensionChange) =>
  ({ version, tree }: DrawingNow): Promise<{ doc_version: number }> => {
    const at = (drawing: DrawingTreeResponse) => ({
      version: drawing.doc_version,
      now: dimensionIn(drawing, id),
    });
    return saveOver<DimensionParams, DimensionParams, { doc_version: number }>({
      doc: drawingId,
      basis,
      // The read of our last write may still be on its way.
      cached: tree?.doc_version === version ? at(tree) : undefined,
      fetch: async () => at(await fetchDrawing(drawingId)),
      changed,
      holds: holdsSent,
      payload: (now) => edit(now ?? (basis.opened as DimensionParams)),
      send: (expected_version, dimension) =>
        updateDimension(drawingId, id, { dimension, expected_version }),
      landed: (stored) => ({ doc_version: stored.version }),
      refusal: (now) =>
        new ChangedElsewhereError(
          "This dimension",
          now,
          changedMeanwhile("This dimension"),
        ),
    });
  };
