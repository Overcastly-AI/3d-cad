/**
 * Writing what makes a sheet releasable: a dimension's properties, the title block,
 * the revision table, the general tolerance and the sheet's unit.
 *
 * Every write is one plain request that replaces a whole value, so sending the
 * previous one back undoes it. Writes queue: typing into one cell and tabbing on to
 * the next must not send the second against the version the first is still making.
 */
import { useCallback, useRef, useState } from "react";

import {
  type DimensionParams,
  type SheetResponse,
  updateDimension,
  updateSheet,
} from "../../api/drawings";
import {
  cellEdit,
  emptyTitleBlock,
  type SheetEdit,
} from "../../drawing/release";
import { SHORT_BLOCK_CELL, TOLERANCE_CELL } from "../../components/SheetBlocks";
import type { DrawingActionContext, DrawingData } from "./useDrawingData";

export function useSheetRelease(
  { docVersion, sheet }: Pick<DrawingData, "docVersion" | "sheet">,
  { drawingId, queryClient, setActionError }: DrawingActionContext,
) {
  const [releaseBusy, setBusy] = useState(false);
  // The newest state known: the drawing as read, or the answer to our last write
  // while that read is still on its way.
  const latest = useRef({ version: docVersion, sheet });
  if (
    docVersion >= latest.current.version ||
    sheet?.id !== latest.current.sheet?.id
  ) {
    latest.current = { version: docVersion, sheet };
  }
  const queue = useRef<Promise<void>>(Promise.resolve());

  const write = useCallback(
    (send: () => Promise<number | null>, failure: string) => {
      queue.current = queue.current.then(async () => {
        setBusy(true);
        setActionError(null);
        try {
          const version = await send();
          if (version === null) return;
          latest.current = { ...latest.current, version };
          await queryClient.invalidateQueries({
            queryKey: ["drawing", drawingId],
          });
          void queryClient.invalidateQueries({ queryKey: ["drawing-sheet"] });
        } catch (error) {
          setActionError(error instanceof Error ? error.message : failure);
        } finally {
          setBusy(false);
        }
      });
      return queue.current;
    },
    [drawingId, queryClient, setActionError],
  );

  /** Edit the sheet from its newest state; null means nothing to change. */
  const editSheet = useCallback(
    (sheetId: string, edit: (now: SheetResponse) => SheetEdit | null) =>
      write(async () => {
        const now = latest.current.sheet;
        // The user has gone to another sheet: its cells are not these.
        if (now === null || now.id !== sheetId) return null;
        const change = edit(now);
        if (change === null) return null;
        const saved = await updateSheet(drawingId, sheetId, {
          ...change,
          expected_version: latest.current.version,
        });
        latest.current = { version: saved.doc_version, sheet: saved.sheet };
        return saved.doc_version;
      }, "The sheet could not be changed."),
    [drawingId, write],
  );

  const handleSheetEdit = useCallback(
    (edit: SheetEdit) => {
      if (sheet !== null) void editSheet(sheet.id, () => edit);
    },
    [sheet, editSheet],
  );

  // --- editing a cell in place ---------------------------------------------------
  const [editingCell, setEditingCell] = useState<string | null>(null);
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
    [sheet, editSheet],
  );
  const handleCommitCell = useCallback(
    (key: string, text: string) => {
      if (sheet !== null) {
        void editSheet(sheet.id, (now) => cellEdit(now, key, text));
      }
    },
    [sheet, editSheet],
  );

  // --- a dimension's properties ---------------------------------------------------
  const [editingDimension, setEditingDimension] = useState<string | null>(null);
  const handleSaveDimension = useCallback(
    (dimensionId: string, dimension: DimensionParams) => {
      void write(async () => {
        const saved = await updateDimension(drawingId, dimensionId, {
          dimension,
          expected_version: latest.current.version,
        });
        return saved.doc_version;
      }, "The dimension could not be changed.");
      setEditingDimension(null);
    },
    [drawingId, write],
  );

  return {
    releaseBusy,
    handleSheetEdit,
    editingCell,
    setEditingCell,
    handleEditCell,
    handleCommitCell,
    editingDimension,
    setEditingDimension,
    handleSaveDimension,
  };
}
