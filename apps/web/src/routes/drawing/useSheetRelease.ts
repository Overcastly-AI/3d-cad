/**
 * Writing what makes a sheet releasable: a dimension's properties, the title block,
 * the revision table, the general tolerance and the sheet's unit.
 *
 * Every write is one plain request that replaces a whole value, so sending the
 * previous one back undoes it.
 */
import { useCallback, useState } from "react";

import {
  type DimensionParams,
  type DrawingTreeResponse,
  fetchDrawing,
  type SheetResponse,
  updateDimension,
  updateSheet,
} from "../../api/drawings";
import { emptyTitleBlock, type SheetEdit } from "../../drawing/release";
import {
  type Basis,
  ChangedElsewhereError,
  holdsSent,
  saveOver,
} from "../../lib/saveOver";
import { SHORT_BLOCK_CELL, TOLERANCE_CELL } from "../../components/SheetBlocks";
import { useCellEditing } from "./useCellEditing";
import type { DrawingActionContext, DrawingData } from "./useDrawingData";

export function useSheetRelease(
  {
    sheet,
    shownSheet,
    shownVersion,
  }: Pick<DrawingData, "sheet" | "shownSheet" | "shownVersion">,
  { drawingId, queryClient, write }: DrawingActionContext,
) {
  const [saving, setSaving] = useState(0);
  const save = useCallback(
    async (...edit: Parameters<typeof write>) => {
      setSaving((n) => n + 1);
      const version = await write(...edit);
      setSaving((n) => n - 1);
      return version;
    },
    [write],
  );

  /** Edit the sheet from its newest state; null means nothing to change. */
  const editSheet = useCallback(
    (sheetId: string, edit: (now: SheetResponse) => SheetEdit | null) =>
      save(async (now) => {
        const state = now.sheet(sheetId);
        const change = state === null ? null : edit(state);
        if (change === null) return null;
        return updateSheet(drawingId, sheetId, {
          ...change,
          expected_version: now.version,
        });
      }, "The sheet could not be changed."),
    [drawingId, save],
  );

  const handleSheetEdit = useCallback(
    (edit: SheetEdit) => {
      if (sheet !== null) void editSheet(sheet.id, () => edit);
    },
    [sheet, editSheet],
  );

  const cells = useCellEditing({
    drawingId,
    sheet,
    shownSheet,
    shownVersion,
    save,
  });
  const { setEditingCell } = cells;
  const handleEditCell = useCallback(
    (key: string) => {
      if (key === TOLERANCE_CELL) {
        const panel = document.getElementById("release-tolerance");
        panel?.scrollIntoView({ block: "nearest" });
        panel?.querySelector("select")?.focus();
        return;
      }
      if (key !== SHORT_BLOCK_CELL) {
        setEditingCell(key);
        return;
      }
      if (sheet === null) return;
      void editSheet(sheet.id, (now) => ({
        title_block: emptyTitleBlock(now),
      }));
      setEditingCell("title");
    },
    [sheet, editSheet, setEditingCell],
  );

  // --- a dimension's properties ---------------------------------------------------
  const [editingDimension, setEditingDimension] = useState<string | null>(null);
  const handleSaveDimension = useCallback(
    async (
      dimensionId: string,
      basis: Basis<DimensionParams>,
      edit: (now: DimensionParams) => DimensionParams,
      changed: (opened: DimensionParams, now: DimensionParams) => boolean,
    ) => {
      const inTree = (drawing: DrawingTreeResponse) =>
        drawing.sheets
          .flatMap((entry) => entry.dimensions)
          .find((row) => row.id === dimensionId)?.dimension ?? null;
      let refusal: ChangedElsewhereError<DimensionParams> | null = null;
      const version = await save(async ({ version: at }) => {
        const tree = queryClient.getQueryData<DrawingTreeResponse>([
          "drawing",
          drawingId,
        ]);
        try {
          return await saveOver<
            DimensionParams,
            DimensionParams,
            { doc_version: number }
          >({
            basis,
            // The read of our last write may still be on its way.
            cached:
              tree?.doc_version === at
                ? { version: at, now: inTree(tree) }
                : undefined,
            fetch: async () => {
              const fresh = await fetchDrawing(drawingId);
              return { version: fresh.doc_version, now: inTree(fresh) };
            },
            changed,
            holds: holdsSent,
            payload: (now) => edit(now ?? (basis.opened as DimensionParams)),
            send: (expected_version, dimension) =>
              updateDimension(drawingId, dimensionId, {
                dimension,
                expected_version,
              }),
            landed: (stored) => ({ doc_version: stored.version }),
            refusal: (now) => {
              refusal = new ChangedElsewhereError("This dimension", now);
              return refusal;
            },
          });
        } catch (error) {
          // The panel says so; the drawing is read again for it.
          if (refusal === null) throw error;
          await queryClient.invalidateQueries({
            queryKey: ["drawing", drawingId],
          });
          return null;
        }
      }, "The dimension could not be changed.");
      if (refusal !== null) throw refusal as ChangedElsewhereError;
      if (version !== null) setEditingDimension(null);
    },
    [drawingId, queryClient, save],
  );

  return {
    releaseBusy: saving > 0,
    handleSheetEdit,
    ...cells,
    handleEditCell,
    editingDimension,
    setEditingDimension,
    handleSaveDimension,
  };
}
