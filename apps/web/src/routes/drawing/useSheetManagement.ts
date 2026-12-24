/**
 * Managing the drawing's sheets once they exist: adding a sheet, re-heading
 * one in place (projection convention, paper orientation), and re-projecting
 * the drafted part. Split out of `DrawingPage.tsx` (SPLIT-DRAWINGPAGE);
 * behaviour unchanged.
 */
import { useCallback, useMemo, useState } from "react";

import { createSheet } from "../../api/drawings";
import { AUTO_SCALE, sheetHeaderForNewSheet } from "../../drawing/layout";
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
    | "docVersion"
    | "sizeValue"
    | "scaleValue"
    | "setScaleValue"
    | "orientationFit"
    | "paperOrientation"
    | "setOrientationOverride"
    | "effectivePartId"
  >,
  { drawingId, queryClient, setActionError }: DrawingActionContext,
  onHeading: (
    change: { projection: SheetProjection } | { orientation: SheetOrientation },
  ) => void,
) {
  const {
    tree,
    sheetCount,
    setActiveSheetIndex,
    sheet,
    docVersion,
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
    setActionError(null);
    void (async () => {
      try {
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
        await createSheet(drawingId, {
          name: header.name,
          size: header.size,
          orientation: header.orientation,
          projection: header.projection,
          expected_version: docVersion,
        });
        // Auto stays Auto: the next layout fits the new paper itself.
        if (header.scaleValue !== null && scaleValue !== AUTO_SCALE) {
          setScaleValue(header.scaleValue);
        }
        await queryClient.invalidateQueries({
          queryKey: ["drawing", drawingId],
        });
        setActiveSheetIndex(sheetCount);
      } catch (error) {
        setActionError(
          error instanceof Error
            ? error.message
            : "The sheet could not be added.",
        );
      } finally {
        setAddingSheet(false);
      }
    })();
  }, [
    addingSheet,
    sheetCount,
    nextSheetName,
    drawingId,
    sizeValue,
    scaleValue,
    docVersion,
    queryClient,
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
    void queryClient.invalidateQueries({
      queryKey: ["drawing-part-tree", effectivePartId],
    });
    void queryClient.invalidateQueries({ queryKey: ["drawing-eval"] });
    // Re-compose the placed sheet too (the VISUAL source) so a reproject repaints.
    void queryClient.invalidateQueries({ queryKey: ["drawing-sheet"] });
  }, [queryClient, effectivePartId]);

  return {
    addingSheet,
    handleAddSheet,
    handleFlipConvention,
    handleFlipOrientation,
    handleFlipPaper,
    handleReproject,
  };
}
