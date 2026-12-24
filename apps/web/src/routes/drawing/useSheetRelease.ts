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
  type SheetResponse,
  updateDimension,
  updateSheet,
} from "../../api/drawings";
import {
  cellEdit,
  emptyTitleBlock,
  type Revision,
  type SheetEdit,
} from "../../drawing/release";
import { SHORT_BLOCK_CELL, TOLERANCE_CELL } from "../../components/SheetBlocks";
import type { DrawingActionContext, DrawingData } from "./useDrawingData";

/** Text typed into a cell that the sheet on screen does not print yet. */
interface KeptText {
  sheetId: string;
  text: string;
  /** The version that prints it; Infinity while it is being saved. */
  version: number;
}

export function useSheetRelease(
  {
    sheet,
    shownSheet,
    shownVersion,
  }: Pick<DrawingData, "sheet" | "shownSheet" | "shownVersion">,
  { drawingId, write }: DrawingActionContext,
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

  // --- editing a cell in place ---------------------------------------------------
  // A revision cell is named by its row, so an open one remembers the rows it was
  // opened on: the table may have changed by the time its text is kept.
  const [editing, setEditing] = useState<{
    key: string;
    rows: readonly Revision[];
  } | null>(null);
  const setEditingCell = useCallback(
    (key: string | null) =>
      setEditing(
        key === null ? null : { key, rows: shownSheet?.revisions ?? [] },
      ),
    [shownSheet],
  );
  const [kept, setKept] = useState<Readonly<Record<string, KeptText>>>({});
  /** What a cell holds now, when the sheet on screen still prints older text. */
  const keptText = (key: string): string | undefined => {
    const own = kept[key];
    return own?.sheetId === sheet?.id && own && own.version > shownVersion
      ? own.text
      : undefined;
  };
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
  const handleCommitCell = useCallback(
    (key: string, text: string) => {
      if (sheet === null) return;
      const own: KeptText = { sheetId: sheet.id, text, version: Infinity };
      setKept((all) => ({ ...all, [key]: own }));
      void editSheet(sheet.id, (now) =>
        cellEdit(now, key, text, editing?.rows),
      ).then((version) =>
        setKept((all) =>
          // Typed over again meanwhile: the later text speaks for itself.
          all[key] === own
            ? { ...all, [key]: { ...own, version: version ?? 0 } }
            : all,
        ),
      );
    },
    [sheet, editSheet, editing],
  );

  // --- a dimension's properties ---------------------------------------------------
  const [editingDimension, setEditingDimension] = useState<string | null>(null);
  const handleSaveDimension = useCallback(
    (dimensionId: string, dimension: DimensionParams) => {
      void save(
        ({ version }) =>
          updateDimension(drawingId, dimensionId, {
            dimension,
            expected_version: version,
          }),
        "The dimension could not be changed.",
      );
      setEditingDimension(null);
    },
    [drawingId, save],
  );

  return {
    releaseBusy: saving > 0,
    handleSheetEdit,
    editingCell: editing?.key ?? null,
    setEditingCell,
    keptText,
    handleEditCell,
    handleCommitCell,
    editingDimension,
    setEditingDimension,
    handleSaveDimension,
  };
}
