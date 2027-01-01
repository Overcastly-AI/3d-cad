/**
 * The size, scale, alignment and place of a laid-out sheet's views. Each gesture is
 * one sheet edit through the page's write queue, and brings along any dimension text
 * still stored as a fixed point of the paper, so it moves with its view.
 */
import { useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import {
  type DrawingTreeResponse,
  type SheetSize,
  type ViewProjection,
  fetchSheetFit,
} from "../../api/drawings";
import type { SheetEdit } from "../../drawing/release";
import {
  type Scale,
  type SheetFitOption,
  type ViewEdit,
  attachedTexts,
  fitEdit,
  placeEdits,
  resetEdits,
} from "../../drawing/setup";
import type { SheetOrientation, SheetProjection } from "./sheetHeader";
import type { DrawingData } from "./useDrawingData";

export function useSheetSetup(
  {
    tree,
    sheet,
    views,
    dimensions,
    composed,
    sheetRearranged,
    docVersion,
    partTree,
  }: Pick<
    DrawingData,
    | "tree"
    | "sheet"
    | "views"
    | "dimensions"
    | "composed"
    | "sheetRearranged"
    | "docVersion"
    | "partTree"
  >,
  drawingId: string,
  onEdit: (
    edit: SheetEdit,
    seen?: DrawingTreeResponse,
    waited?: boolean,
  ) => void,
) {
  const send = useCallback(
    (edit: SheetEdit, seen?: DrawingTreeResponse, waited?: boolean) => {
      const texts = attachedTexts(dimensions, composed?.views ?? []);
      onEdit(
        texts.length === 0 ? edit : { ...edit, dimension_texts: texts },
        seen,
        waited,
      );
    },
    [dimensions, composed, onEdit],
  );
  const editView = useCallback(
    (edit: ViewEdit) => send({ views: [edit] }),
    [send],
  );

  // Asked for when the sheet has an issue, or when the user opens Fit.
  const [fitOpen, setFitOpen] = useState(false);
  const wanted = fitOpen || (composed?.layout_issues ?? []).length > 0;
  const fitQuery = useQuery({
    queryKey: [
      "drawing-fit",
      sheet?.id,
      docVersion,
      partTree?.tree_version ?? null,
    ],
    enabled: wanted && sheet !== null && views.length > 0,
    queryFn: () => fetchSheetFit(drawingId, sheet?.id ?? null),
    staleTime: Infinity,
  });

  return {
    handleSheetSize: (size: SheetSize) => send({ size }),
    handleSheetScale: (scale: Scale) => send({ scale }),
    handleSheetHeading: (
      change:
        { projection: SheetProjection } | { orientation: SheetOrientation },
    ) => send(change),
    handleViewScale: (viewId: string, scale: Scale) =>
      editView({ view_id: viewId, scale }),
    handleAlignView: (viewId: string, aligned: boolean) =>
      editView({ view_id: viewId, aligned }),
    handlePlaceView: (
      viewId: string,
      position: { x_mm: number; y_mm: number },
      waited: boolean,
    ) => {
      // A place on a paper whose views have since moved is no place on the new one.
      if (composed === undefined || sheetRearranged) return;
      send(
        { views: placeEdits(viewId, position, views, composed) },
        tree,
        waited,
      );
    },
    handleResetView: (viewId: string) =>
      send({ views: resetEdits(viewId, views) }),
    /** Return every hand-placed view of these projections to auto-layout. */
    handleAutoPlaceViews: (projections: readonly ViewProjection[]) => {
      const moved = views.filter(
        (v) => projections.includes(v.projection) && !v.auto_place,
      );
      if (moved.length === 0) return;
      const edits = moved.flatMap((v) => resetEdits(v.id, views));
      send({ views: [...new Map(edits.map((e) => [e.view_id, e])).values()] });
    },
    fitOpen,
    setFitOpen,
    fit: wanted ? fitQuery.data : undefined,
    fitFailed: wanted && fitQuery.isError,
    handleTakeFit: (option: SheetFitOption) => {
      setFitOpen(false);
      send(fitEdit(option, views));
    },
  };
}
