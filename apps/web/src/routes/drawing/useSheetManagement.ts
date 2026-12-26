/**
 * Managing the drawing's sheets once they exist: adding a sheet, re-heading
 * one in place (projection convention, paper orientation), and re-projecting
 * the drafted part. Split out of `DrawingPage.tsx` (SPLIT-DRAWINGPAGE);
 * behaviour unchanged.
 */
import { newSheet } from "../../drawing/newIn";
import { isCancelledError } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";

import { createSheet } from "../../api/drawings";
import { AUTO_SCALE, sheetHeaderForNewSheet } from "../../drawing/layout";
import { useLastCommandStore } from "../../shortcuts/lastCommand";
import {
  OTHER_CONVENTION,
  OTHER_ORIENTATION,
  type SheetOrientation,
  type SheetProjection,
} from "./sheetHeader";
import type { DrawingActionContext, DrawingData } from "./useDrawingData";

export function useSheetManagement(
  data: Pick<
    DrawingData,
    | "tree"
    | "sheetCount"
    | "setActiveSheetIndex"
    | "sheet"
    | "sizeValue"
    | "scaleValue"
    | "setScaleValue"
    | "orientationFit"
    | "paperOrientation"
    | "setOrientationOverride"
    | "effectivePartId"
  >,
  { drawingId, queryClient, write, setActionError }: DrawingActionContext,
  onHeading: (
    change: { projection: SheetProjection } | { orientation: SheetOrientation },
  ) => void,
) {
  const {
    tree,
    sheetCount,
    setActiveSheetIndex,
    sheet,
    sizeValue,
    scaleValue,
    setScaleValue,
    orientationFit,
    paperOrientation,
    setOrientationOverride,
    effectivePartId,
  } = data;

  // Append a new (empty) sheet and switch to it (FINDINGS #18). The new sheet is
  // laid out through the SAME flow the first sheet uses — selecting it makes the
  // Set-up band + layout actions target its id (createView takes the sheet id, so
  // no per-index guesswork). Appends at the tip → its index is the old count.
  const [addingSheet, setAddingSheet] = useState(false);
  // `Sheet ${count + 1}` collides after a delete: with Sheet 1/2/3, removing
  // Sheet 2 leaves count 2, so the next add is another "Sheet 3" — two tabs
  // with the same label (the tab renders `sheet.name`). Take the lowest free
  // number instead, so names stay unique and stable across deletes.
  const nextSheetName = useMemo(() => {
    const taken = new Set((tree?.sheets ?? []).map((s) => s.sheet.name));
    let n = 1;
    while (taken.has(`Sheet ${n}`)) n += 1;
    return `Sheet ${n}`;
  }, [tree]);
  const handleAddSheet = useCallback(() => {
    if (addingSheet || sheetCount === 0) return;
    setAddingSheet(true);
    void write(
      async ({ version }) => {
        // The SAME derivation Sheet 1 is born from (`sheetHeaderForNewSheet`) —
        // this used to be the one smart call site while the four Sheet-1 paths
        // wrote literals, which is exactly the defect REACH-3-FLOW names.
        const header = sheetHeaderForNewSheet({
          name: nextSheetName,
          size: sizeValue,
          layout: "standard",
          fit: orientationFit,
          inherit: sheet,
        });
        const saved = await createSheet(drawingId, {
          name: header.name,
          size: header.size,
          orientation: header.orientation,
          projection: header.projection,
          expected_version: version,
        });
        // Auto stays Auto: the next layout fits the new paper itself.
        if (header.scaleValue !== null && scaleValue !== AUTO_SCALE) {
          setScaleValue(header.scaleValue);
        }
        return saved;
      },
      "The sheet could not be added.",
      newSheet(nextSheetName),
    ).then((version) => {
      if (version !== null) setActiveSheetIndex(sheetCount);
      setAddingSheet(false);
    });
  }, [
    addingSheet,
    sheetCount,
    nextSheetName,
    drawingId,
    sizeValue,
    scaleValue,
    write,
    orientationFit,
    sheet,
  ]);

  // Re-heading the sheet in place (REACH-3): the projection convention and the paper
  // orientation are the sheet's, so a flip is one sheet edit and the server composes
  // the views on the new paper, automatic ones laid out again and the ones placed by
  // hand kept about its middle. The scale stays; it has its own control.
  const handleFlipConvention = useCallback(() => {
    if (sheet === null) return;
    onHeading({ projection: OTHER_CONVENTION[sheet.projection] });
  }, [sheet, onHeading]);
  const handleFlipOrientation = useCallback(() => {
    if (sheet === null) return;
    onHeading({ orientation: OTHER_ORIENTATION[sheet.orientation] });
  }, [sheet, onHeading]);
  /**
   * The paper control on the SET-UP screen — the one place a wrong proposal can
   * be answered before it costs anything (REACH-3-FLOW's P2 flag: the header
   * cells were post-layout only, i.e. absent from the only screen that could
   * have prevented the problem). Same gesture either side of the sheet's
   * existence: re-head the sheet if there is one, otherwise record the answer
   * the very first create will be born with.
   */
  const handleFlipPaper = useCallback(() => {
    if (sheet !== null) {
      handleFlipOrientation();
      return;
    }
    setOrientationOverride(OTHER_ORIENTATION[paperOrientation]);
  }, [sheet, handleFlipOrientation, paperOrientation]);

  const handleReproject = useCallback(() => {
    useLastCommandStore.getState().note("drawing", "reproject");
    setActionError(null);
    // The part, its picks and the placed sheet. The last sheet stays up if one of
    // them fails, so say that it is not the part as it is now.
    void Promise.all(
      [
        ["drawing-part-tree", effectivePartId],
        ["drawing-eval"],
        ["drawing-sheet"],
      ].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }, { throwOnError: true }),
      ),
    ).catch((error: unknown) => {
      if (isCancelledError(error)) return;
      setActionError(
        "The sheet could not be drawn again. It may be out of date.",
      );
    });
  }, [queryClient, effectivePartId, setActionError]);

  return {
    addingSheet,
    handleAddSheet,
    handleFlipConvention,
    handleFlipOrientation,
    handleFlipPaper,
    handleReproject,
  };
}
