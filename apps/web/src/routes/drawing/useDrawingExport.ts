/**
 * The drawing's exports: the client-side SVG serialize of the on-screen sheet
 * and the server-composed PDF / DXF downloads. Split out of `DrawingPage.tsx`
 * (SPLIT-DRAWINGPAGE); behaviour unchanged.
 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import {
  type DrawingExportFormat,
  DrawingIncompleteError,
  exportDrawing,
  exportDrawingMaterialsCsv,
} from "../../api/exportDrawing";
import { downloadBlob } from "../../api/exportPart";
import { useLastExport } from "../../features/lastExport";
import { outputHeld } from "../../features/output";
import { exportSheetSvg, saysNotComplete } from "../../drawing/exportSvg";
import { printGapReason } from "../../drawing/printGaps";
import type { DrawingActionContext, DrawingData } from "./useDrawingData";
import type { DrawingNow } from "./useDrawingWrites";

export function useDrawingExport(
  {
    tree,
    hasLayout,
    activeSheetId,
    composed,
    shownVersion,
    sheetOutdated,
  }: Pick<
    DrawingData,
    | "tree"
    | "hasLayout"
    | "activeSheetId"
    | "composed"
    | "shownVersion"
    | "sheetOutdated"
  >,
  {
    drawingId,
    setActionError,
    inTurn,
  }: Omit<DrawingActionContext, "queryClient" | "write">,
) {
  const sheetSvgRef = useRef<SVGSVGElement>(null);
  const name = tree?.drawing.name ?? "drawing";
  // The sheet as it is when an export's turn comes, not when it was asked for.
  const screen = useRef({
    composed,
    shownVersion,
    sheetOutdated,
    activeSheetId,
  });
  useLayoutEffect(() => {
    screen.current = { composed, shownVersion, sheetOutdated, activeSheetId };
  }, [composed, shownVersion, sheetOutdated, activeSheetId]);

  const [exporting, setExporting] = useState(false);
  const running = useRef(false);
  /** An export waiting for "yes, without them". */
  const [pending, setPending] = useState<{
    format: DrawingExportFormat;
    sheetId: string | null;
    reason: string;
  } | null>(null);

  /** A view was dropped during a save, so its own save is not in the queue yet. */
  const drop = useRef<Promise<void>>(Promise.resolve());
  const waitForDrop = useCallback(() => {
    let over = () => undefined as void;
    drop.current = new Promise((resolve) => (over = resolve));
    return () => over();
  }, []);

  /** One export at a time, and never without the edits made before it. A message
   * about one of those edits stays up beside the export. */
  const issue = useCallback(
    (failure: string, send: (now: DrawingNow) => Promise<void> | void) => {
      if (!hasLayout || running.current || outputHeld()) return;
      running.current = true;
      setExporting(true);
      void drop.current
        .then(() => inTurn((now) => now))
        .then(send)
        .catch((error: unknown) =>
          setActionError(error instanceof Error ? error.message : failure),
        )
        .finally(() => {
          running.current = false;
          setExporting(false);
        });
    },
    [hasLayout, inTurn, setActionError],
  );

  // The SVG is the sheet on screen, written out as it is. While that sheet is
  // behind the drawing or its part, and for a PDF or a DXF always, the server
  // draws the newest one, and says itself what it would leave off.
  const exportAs = useCallback(
    (format: DrawingExportFormat, allowIncomplete: boolean) =>
      issue(
        `The drawing could not be exported to ${format.toUpperCase()}.`,
        async (now) => {
          const on = screen.current;
          const current =
            !on.sheetOutdated &&
            on.shownVersion === now.version &&
            on.activeSheetId === activeSheetId;
          // Nothing goes missing from a print unannounced (DRAW-ERROR-PRINTS).
          const reason =
            current && !allowIncomplete ? printGapReason(on.composed) : null;
          if (reason !== null) {
            setPending({ format, sheetId: activeSheetId, reason });
            return;
          }
          const svg = sheetSvgRef.current;
          if (format === "svg" && current && svg !== null) {
            exportSheetSvg(svg, name, saysNotComplete(on.composed?.notes));
            useLastExport.getState().note("sheet", format);
            return;
          }
          try {
            const { blob, filename } = await exportDrawing(
              drawingId,
              format,
              activeSheetId,
              undefined,
              { allowIncomplete },
            );
            downloadBlob(blob, filename);
            useLastExport.getState().note("sheet", format);
          } catch (error) {
            if (!(error instanceof DrawingIncompleteError)) throw error;
            // The sheet changed since it was drawn here: ask with the server's
            // own words.
            setPending({
              format,
              sheetId: activeSheetId,
              reason: error.message,
            });
          }
        },
      ),
    [issue, activeSheetId, name, drawingId],
  );
  const requestExport = useCallback(
    (format: DrawingExportFormat) => {
      setActionError(null);
      exportAs(format, false);
    },
    [setActionError, exportAs],
  );
  const confirmExport = useCallback(() => {
    if (pending === null) return;
    setPending(null);
    exportAs(pending.format, true);
  }, [pending, exportAs]);
  const handleExportSvg = useCallback(
    () => requestExport("svg"),
    [requestExport],
  );
  const handleExportPdf = useCallback(
    () => requestExport("pdf"),
    [requestExport],
  );
  const handleExportDxf = useCallback(
    () => requestExport("dxf"),
    [requestExport],
  );

  // A materials sheet's yard order as CSV (HOUSE-DRAWINGS): the same lines
  // as its table and the cut-list panel, for a spreadsheet or a yard's portal.
  const handleExportCsv = useCallback(() => {
    setActionError(null);
    issue("The materials list could not be written as CSV.", async () => {
      const { blob, filename } = await exportDrawingMaterialsCsv(
        drawingId,
        activeSheetId,
      );
      downloadBlob(blob, filename);
      useLastExport.getState().note("sheet", "csv");
    });
  }, [setActionError, issue, drawingId, activeSheetId]);

  return {
    sheetSvgRef,
    waitForDrop,
    exporting,
    /** The question to ask before the export, for the sheet it was asked on. */
    incompleteExport:
      pending !== null && pending.sheetId === activeSheetId
        ? {
            format: pending.format,
            reason: pending.reason,
            onConfirm: confirmExport,
            onCancel: () => setPending(null),
          }
        : null,
    handleExportSvg,
    handleExportPdf,
    handleExportDxf,
    handleExportCsv,
  };
}
