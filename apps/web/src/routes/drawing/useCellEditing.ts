/**
 * Typing in the title block and the revision table where they stand. The sheet may
 * be drawn again while a cell is open, with rows added or removed: the cell stays
 * with its revision, and text that has nowhere to go is handed back, never dropped.
 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { type SheetResponse, updateSheet } from "../../api/drawings";
import { cellEdit, cellTarget } from "../../drawing/release";
import {
  type CellSave,
  type RevisionTable,
  followCell,
} from "../../drawing/revisionRows";
import type { DrawingWrite } from "./useDrawingWrites";

/** Text that could not be saved, for the user to use again. */
export interface UnsavedText {
  label: string;
  text: string;
  reason: string;
}

const GONE = "That revision is no longer in the table.";

const tableOf = (sheet: SheetResponse): RevisionTable => ({
  sheetId: sheet.id,
  rows: sheet.revisions ?? [],
  saves: [],
});

export function useCellEditing({
  drawingId,
  sheet,
  shownSheet,
  shownVersion,
  save,
}: {
  drawingId: string;
  sheet: SheetResponse | null;
  /** The sheet on screen, whose cells are clicked. */
  shownSheet: SheetResponse | null;
  shownVersion: number;
  save: DrawingWrite;
}) {
  const table = useRef<RevisionTable | null>(null);
  useLayoutEffect(() => {
    const last = table.current;
    const next = shownSheet === null ? null : tableOf(shownSheet);
    if (next !== null && last?.sheetId === next.sheetId) {
      // What the new sheet does not print yet is still newer than it.
      next.saves = last.saves.flatMap((entry) => {
        const key =
          entry.save.version > shownVersion
            ? followCell(entry.key, last, next.rows)
            : null;
        return key === null ? [] : [{ key, save: entry.save }];
      });
    }
    table.current = next;
  }, [shownSheet, shownVersion]);

  // The open cell, by the name it had on the sheet it was clicked on.
  const [editing, setEditing] = useState<{
    id: number;
    key: string;
    table: RevisionTable;
  } | null>(null);
  const opened = useRef(0);
  const setEditingCell = useCallback((key: string | null) => {
    const on = table.current;
    opened.current += 1;
    setEditing(
      key === null || on === null
        ? null
        : { id: opened.current, key, table: on },
    );
  }, []);
  const open =
    editing !== null && editing.table.sheetId === sheet?.id ? editing : null;
  const found =
    open && followCell(open.key, open.table, shownSheet?.revisions ?? []);

  /** What a cell holds now, when the sheet on screen still prints older text. */
  const keptText = (key: string): string | undefined =>
    table.current?.saves
      .filter((entry) => entry.key === key && entry.save.version > shownVersion)
      .at(-1)?.save.text;

  const [unsaved, setUnsaved] = useState<readonly UnsavedText[]>([]);
  const handleCommitCell = useCallback(
    (text: string) => {
      if (editing === null) return;
      const { key, table: on } = editing;
      const own: CellSave = { text: text.trim(), version: Infinity };
      on.saves.push({ key, save: own });
      const current = table.current;
      if (
        current !== null &&
        current !== on &&
        current.sheetId === on.sheetId
      ) {
        const at = followCell(key, on, current.rows);
        if (at !== null) current.saves.push({ key: at, save: own });
      }
      void save(async (now) => {
        try {
          const state = now.sheet(on.sheetId);
          const at = state && followCell(key, on, state.revisions ?? []);
          if (state === null || at === null) throw new Error(GONE);
          const change = cellEdit(state, at, text);
          if (change === null) {
            own.version = now.version;
            return null;
          }
          const saved = await updateSheet(drawingId, on.sheetId, {
            ...change,
            expected_version: now.version,
          });
          own.version = saved.doc_version;
          return saved;
        } catch (error) {
          own.version = 0;
          setUnsaved((all) => [
            ...all,
            {
              label: cellTarget(key)?.label ?? "Text",
              text: text.trim(),
              reason:
                error instanceof Error
                  ? error.message
                  : "The sheet could not be changed.",
            },
          ]);
          return null;
        }
      }, "The sheet could not be changed.");
    },
    [drawingId, editing, save],
  );

  /** Take out the revision this cell is in, wherever its row is by then. */
  const handleRemoveRevision = useCallback(
    (key: string) => {
      const on = table.current;
      if (on === null) return;
      void save(async (now) => {
        const state = now.sheet(on.sheetId);
        const at = state && followCell(key, on, state.revisions ?? []);
        const target = at === null ? null : cellTarget(at);
        if (state === null || target?.kind !== "revision") {
          throw new Error(GONE);
        }
        return updateSheet(drawingId, on.sheetId, {
          revisions: (state.revisions ?? []).filter((_, i) => i !== target.row),
          expected_version: now.version,
        });
      }, GONE);
    },
    [drawingId, save],
  );

  return {
    handleRemoveRevision,
    /** The open cell's name on the sheet on screen; its old one when it is gone. */
    editingCell: open === null ? null : (found ?? open.key),
    /** One per opening, whatever the cell is called meanwhile. */
    editingId: open?.id ?? 0,
    editingGone: open !== null && found === null,
    setEditingCell,
    keptText,
    handleCommitCell,
    unsaved,
    dismissUnsaved: useCallback(() => setUnsaved([]), []),
  };
}
