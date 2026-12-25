/**
 * Typing in the title block and the revision table where they stand. The sheet may
 * be drawn again while a cell is open, with rows added or removed: the cell stays
 * with its revision, and text that has nowhere to go is handed back, never dropped.
 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import {
  fetchDrawing,
  type SheetResponse,
  updateSheet,
} from "../../api/drawings";
import { cellEdit, cellTarget, type SheetEdit } from "../../drawing/release";
import {
  type CellSave,
  type RevisionTable,
  followCell,
} from "../../drawing/revisionRows";
import { isStale } from "../../api/envelope";
import { isStaleOrLost, sameValue } from "../../lib/saveEdit";
import { holdsSent } from "../../lib/saveOver";
import {
  type DrawingNow,
  drawingNow,
  type DrawingWrite,
} from "./useDrawingWrites";

/** Text that could not be saved, for the user to use again. */
export interface UnsavedText {
  label: string;
  text: string;
  reason: string;
}

const GONE = "That revision is no longer in the table.";
const RETYPED =
  "That cell was changed in another window, so your text was not saved.";

/** A title block cell's text; a revision's row is followed by all it says. */
function titleText(sheet: SheetResponse | null, key: string): string | null {
  const target = cellTarget(key);
  return target?.kind === "title"
    ? (sheet?.title_block?.[target.key] ?? "")
    : null;
}

const tableOf = (sheet: SheetResponse): RevisionTable => ({
  sheetId: sheet.id,
  rows: sheet.revisions ?? [],
  saves: [],
});

/**
 * Edit a sheet from its state when the edit's turn comes, and once more from a
 * fresh read if another window's edit came first. `plan` says what to write, or
 * null for nothing, and throws when what it is about was changed.
 */
async function editSheet(
  drawingId: string,
  sheetId: string,
  first: DrawingNow,
  plan: (state: SheetResponse | null) => SheetEdit | null,
) {
  let sent: SheetEdit | null = null;
  const attempt = async (now: DrawingNow) => {
    const change = plan(now.sheet(sheetId));
    if (change === null) return null;
    sent = change;
    return updateSheet(drawingId, sheetId, {
      ...change,
      expected_version: now.version,
    });
  };
  try {
    return await attempt(first);
  } catch (error) {
    if (!isStaleOrLost(error)) throw error;
    const now = drawingNow(await fetchDrawing(drawingId));
    const state = now.sheet(sheetId);
    // Only the reply was lost: it is saved.
    if (
      state !== null &&
      sent !== null &&
      holdsSent(
        sent,
        Object.fromEntries(
          Object.keys(sent).map((key) => [
            key,
            (state as Record<string, unknown>)[key],
          ]),
        ),
      )
    ) {
      return { doc_version: now.version, sheet: state };
    }
    // Sent and never answered, and more than one edit later: it may have been
    // stored and undone since (`lib/saveRule.ts`, rule 4).
    if (!isStale(error) && now.version > first.version + 1) {
      throw new Error(RETYPED);
    }
    return attempt(now);
  }
}

export function useCellEditing({
  drawingId,
  sheet,
  shownSheet,
  shownVersion,
  save,
  reread,
}: {
  drawingId: string;
  sheet: SheetResponse | null;
  /** The sheet on screen, whose cells are clicked. */
  shownSheet: SheetResponse | null;
  shownVersion: number;
  save: DrawingWrite;
  /** Read the drawing again: a cell was refused over what it holds now. */
  reread: () => Promise<unknown>;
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
    /** What a title block cell said. */
    was: string | null;
  } | null>(null);
  const opened = useRef(0);
  // What the user reads: the sheet as drawn, not as last fetched.
  const shown = useRef(shownSheet);
  useLayoutEffect(() => {
    shown.current = shownSheet;
  }, [shownSheet]);
  const setEditingCell = useCallback((key: string | null) => {
    const on = table.current;
    opened.current += 1;
    setEditing(
      key === null || on === null
        ? null
        : {
            id: opened.current,
            key,
            table: on,
            was: titleText(shown.current, key),
          },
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
      const { key, table: on, was } = editing;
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
          const saved = await editSheet(drawingId, on.sheetId, now, (state) => {
            const at = state && followCell(key, on, state.revisions ?? []);
            if (state === null || at === null) throw new Error(GONE);
            const change = cellEdit(state, at, text);
            // Changed since it was opened, and not by an edit made here.
            const says = titleText(state, key);
            const known = [
              was,
              ...on.saves
                .filter(
                  // Not one that was refused.
                  ({ key: at, save }) =>
                    at === key && save !== own && save.version > 0,
                )
                .map((entry) => entry.save.text),
            ];
            if (change !== null && !known.some((t) => sameValue(t, says))) {
              throw new Error(RETYPED);
            }
            return change;
          });
          own.version = saved?.doc_version ?? now.version;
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
          await reread();
          return null;
        }
      }, "The sheet could not be changed.");
    },
    [drawingId, editing, save, reread],
  );

  /** Take out the revision this cell is in, wherever its row is by then. */
  const handleRemoveRevision = useCallback(
    (key: string) => {
      const on = table.current;
      if (on === null) return;
      void save(async (now) => {
        return editSheet(drawingId, on.sheetId, now, (state) => {
          const at = state && followCell(key, on, state.revisions ?? []);
          const target = at === null ? null : cellTarget(at);
          if (state === null || target?.kind !== "revision") {
            throw new Error(GONE);
          }
          return {
            revisions: (state.revisions ?? []).filter(
              (_, i) => i !== target.row,
            ),
          };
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
