/**
 * The sheet on screen: the last one whose paper and picks are both in. After an
 * edit it stays up, with whatever is open on it, until the new pair is ready, and
 * then the two are swapped together. Another sheet, or another source, never
 * borrows it.
 */
import { useRef } from "react";

import type {
  AnnotationResponse,
  ComposedSheet,
  DimensionResponse,
  EvaluateDrawingViewsResult,
  SheetResponse,
  ViewResponse,
} from "../../api/drawings";

/** A composed sheet with the picks and the drawing state it was drawn from. */
export interface DrawnSheet {
  composed: ComposedSheet;
  /** Undefined for an assembly, and when the evaluate failed. */
  evaluation: EvaluateDrawingViewsResult | undefined;
  sheet: SheetResponse;
  views: readonly ViewResponse[];
  dimensions: readonly DimensionResponse[];
  annotations: readonly AnnotationResponse[];
  sourceId: string | null;
  version: number;
}

/** What decides where the views lie: a point of the paper means the same on two
 * sheets only while this is equal. */
function arrangement(
  sheet: SheetResponse,
  views: readonly ViewResponse[],
): string {
  return JSON.stringify([
    sheet.size,
    sheet.orientation,
    sheet.projection,
    sheet.scale,
    views.map((v) => [v.id, v.position, v.auto_place, v.aligned, v.scale]),
  ]);
}

export function useShownSheet({
  latest,
  settled,
  failed,
}: {
  /** The drawing as it is now; `composed` undefined while it is being drawn. */
  latest:
    | (Omit<DrawnSheet, "composed"> & { composed: ComposedSheet | undefined })
    | null;
  /** The paper and its picks have both answered. */
  settled: boolean;
  /** The new paper cannot be drawn at all. */
  failed: boolean;
}) {
  const held = useRef<DrawnSheet | null>(null);
  const { composed } = latest ?? {};
  const ready = latest !== null && settled && composed !== undefined;
  if (ready) held.current = { ...latest, composed };
  else if (
    failed ||
    held.current?.sheet.id !== latest?.sheet.id ||
    held.current?.sourceId !== latest?.sourceId
  ) {
    held.current = null;
  }
  const shown = held.current;
  return {
    shown,
    /** The drawing has moved on from the sheet on screen. */
    behind: shown !== null && !ready,
    /** ... and its views no longer lie where that sheet draws them. */
    rearranged:
      shown !== null &&
      latest !== null &&
      !ready &&
      arrangement(shown.sheet, shown.views) !==
        arrangement(latest.sheet, latest.views),
  };
}
