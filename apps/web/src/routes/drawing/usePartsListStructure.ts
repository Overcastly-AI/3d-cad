/**
 * The parts list's structure: Top level, Indented or Parts only
 * (DRAWING-PARTS-LIST-LEVEL), SolidWorks' BOM types. The choice is stored on
 * the sheet, so it is a sheet write: it bumps `doc_version`, which re-keys the
 * BOM query, and the server numbers the list in the new structure. While the
 * write is in flight the control shows the choice the user just made.
 */
import { useCallback, useState } from "react";

import { updateSheet, type PartsListStructure } from "../../api/drawings";
import { sheetEditOf } from "../../drawing/editOf";
import type { DrawingActionContext, DrawingData } from "./useDrawingData";

export function usePartsListStructure(
  { sheet }: Pick<DrawingData, "sheet">,
  { drawingId, write }: DrawingActionContext,
) {
  const [pending, setPending] = useState<PartsListStructure | null>(null);
  const stored: PartsListStructure = sheet?.parts_list_structure ?? "top_level";

  const setStructure = useCallback(
    (structure: PartsListStructure) => {
      if (sheet === null || pending !== null || structure === stored) return;
      setPending(structure);
      void write(
        ({ version }) =>
          updateSheet(drawingId, sheet.id, {
            expected_version: version,
            parts_list_structure: structure,
          }),
        "The parts list structure could not be changed.",
        sheetEditOf(sheet.id, { parts_list_structure: structure }),
      ).then(() => setPending(null));
    },
    [sheet, pending, stored, drawingId, write],
  );

  return {
    partsListStructure: pending ?? stored,
    partsListBusy: pending !== null,
    setPartsListStructure: setStructure,
  };
}
