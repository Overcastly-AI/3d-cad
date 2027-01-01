/**
 * Writing what makes a sheet releasable: a dimension's properties, the title block,
 * the revision table, the general tolerance and the sheet's unit.
 *
 * Every write is one plain request that replaces a whole value, so sending the
 * previous one back undoes it.
 */
import { useCallback, useState } from "react";

import { updateSheet } from "../../api/drawings";
import { madeOn, sheetEditOf } from "../../drawing/editOf";
import type { DrawingTreeResponse } from "../../api/drawings";
import { emptyTitleBlock, type SheetEdit } from "../../drawing/release";
import { ChangedElsewhereError } from "../../lib/saveOver";
import { changeDimension, type DimensionChange } from "./saveDimension";
import { SHORT_BLOCK_CELL, TOLERANCE_CELL } from "../../components/SheetBlocks";
import { useCellEditing } from "./useCellEditing";
import type { DrawingActionContext, DrawingData } from "./useDrawingData";

type DimensionForm = [
  basis: DimensionChange["basis"],
  edit: DimensionChange["edit"],
  changed: DimensionChange["changed"],
];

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

  const handleSheetEdit = useCallback(
    /** `seen`: the drawing it was made on, for an edit that may wait its turn.
     * `waited`: it was made during an earlier save, which has ended since. */
    (edit: SheetEdit, seen?: DrawingTreeResponse, waited = false) => {
      if (sheet === null) return;
      const replaces = sheetEditOf(sheet.id, edit);
      void save(
        ({ version }) =>
          updateSheet(drawingId, sheet.id, {
            ...edit,
            expected_version: version,
          }),
        "The sheet could not be changed.",
        seen === undefined ? replaces : madeOn(replaces, drawingId, seen),
        waited,
      );
    },
    [sheet, drawingId, save],
  );

  const reread = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["drawing", drawingId] }),
    [queryClient, drawingId],
  );
  const cells = useCellEditing({
    drawingId,
    sheet,
    shownSheet,
    shownVersion,
    save,
    reread,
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
      // Turned to the full form with what it says by then: only the form is new.
      const formOf = (tree: DrawingTreeResponse) =>
        tree.sheets.find((entry) => entry.sheet.id === sheet.id)?.sheet
          .title_block?.format ?? null;
      void save(
        async (now) => {
          const state = now.sheet(sheet.id);
          if (state === null) return null;
          return updateSheet(drawingId, sheet.id, {
            title_block: emptyTitleBlock(state),
            expected_version: now.version,
          });
        },
        "The sheet could not be changed.",
        {
          what: "The title block",
          of: formOf,
          done: (tree) => formOf(tree) === "full",
        },
      );
      setEditingCell("title");
    },
    [sheet, drawingId, save, setEditingCell],
  );

  // --- a dimension's properties ---------------------------------------------------
  const [editingDimension, setEditingDimension] = useState<string | null>(null);
  /** The one whose OK is on its way: its panel is open, but nothing is in hand. */
  const [savingDimension, setSavingDimension] = useState<string | null>(null);
  const handleSaveDimension = useCallback(
    async (dimensionId: string, ...change: DimensionForm) => {
      const [basis, edit, changed] = change;
      const send = changeDimension(drawingId, dimensionId, {
        basis,
        edit,
        changed,
      });
      let refusal: ChangedElsewhereError | null = null;
      setSavingDimension(dimensionId);
      const version = await save(async (now) => {
        try {
          return await send(now);
        } catch (error) {
          if (!(error instanceof ChangedElsewhereError)) throw error;
          // The panel says so; the drawing is read again for it.
          refusal = error;
          await reread();
          return null;
        }
      }, "The dimension could not be changed.").finally(() =>
        setSavingDimension(null),
      );
      if (refusal !== null) throw refusal as ChangedElsewhereError;
      if (version !== null) setEditingDimension(null);
    },
    [drawingId, queryClient, save],
  );
  /** The same change from a menu, where the page says what was refused. */
  const handleChangeDimension = useCallback(
    (dimensionId: string, change: DimensionChange) =>
      void save(
        changeDimension(drawingId, dimensionId, change),
        "The dimension could not be changed.",
      ),
    [drawingId, save],
  );

  return {
    releaseBusy: saving > 0,
    handleSheetEdit,
    ...cells,
    handleEditCell,
    editingDimension,
    savingDimension,
    setEditingDimension,
    handleSaveDimension,
    handleChangeDimension,
  };
}
