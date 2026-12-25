/**
 * The drawing's exports: the client-side SVG serialize of the on-screen sheet
 * and the server-composed PDF / DXF downloads. Split out of `DrawingPage.tsx`
 * (SPLIT-DRAWINGPAGE); behaviour unchanged.
 */
import { useCallback, useRef, useState } from "react";

import {
  type DrawingExportFormat,
  DrawingIncompleteError,
  exportDrawing,
  exportDrawingMaterialsCsv,
} from "../../api/exportDrawing";
import { downloadBlob } from "../../api/exportPart";
import { exportSheetSvg, saysNotComplete } from "../../drawing/exportSvg";
import { printGapReason } from "../../drawing/printGaps";
import type { DrawingActionContext, DrawingData } from "./useDrawingData";

export function useDrawingExport(
  {
    tree,
    hasLayout,
    activeSheetId,
    composed,
    shownVersion,
  }: Pick<
    DrawingData,
    "tree" | "hasLayout" | "activeSheetId" | "composed" | "shownVersion"
  >,
  {
    drawingId,
    setActionError,
    inTurn,
  }: Omit<DrawingActionContext, "queryClient" | "write">,
) {
  // ---------------------------------------------------------------------
  // Export SVG (#5): serialize the already-rendered sheet <svg> to a
  // standalone, self-contained .svg and hand it to the browser as a download.
  // The renderer IS the export — no second drafting engine (DRY).
  // ---------------------------------------------------------------------
  const sheetSvgRef = useRef<SVGSVGElement>(null);
  const writeSvg = useCallback(() => {
    const svg = sheetSvgRef.current;
    if (svg === null) return;
    setActionError(null);
    try {
      exportSheetSvg(
        svg,
        tree?.drawing.name ?? "drawing",
        saysNotComplete(composed?.notes),
      );
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "The drawing could not be exported.",
      );
    }
  }, [tree, composed]);

  // ---------------------------------------------------------------------
  // Server-composed export (DE-2 PDF, DE-3 DXF): the shop deliverables. Unlike
  // Export SVG (which serializes the on-screen <svg>), the gateway composes the
  // sheet from the SAME persisted placement — byte-deterministic — and streams
  // the artifact bytes back, which we hand to the browser as a named download.
  // ONE in-flight + error path drives every server format (DRY); the SVG path
  // stays separate because it is a synchronous client-side serialize.
  // ---------------------------------------------------------------------
  const [exporting, setExporting] = useState(false);
  /** An export waiting for "yes, without them". */
  const [pending, setPending] = useState<{
    format: DrawingExportFormat;
    sheetId: string | null;
    reason: string;
  } | null>(null);
  const runServerExport = useCallback(
    (format: DrawingExportFormat, allowIncomplete = false) => {
      if (!hasLayout || exporting) return;
      setExporting(true);
      setActionError(null);
      void (async () => {
        try {
          // Never an issue without the edit that was just made.
          await inTurn(() => undefined);
          const { blob, filename } = await exportDrawing(
            drawingId,
            format,
            activeSheetId,
            undefined,
            { allowIncomplete },
          );
          downloadBlob(blob, filename);
        } catch (error) {
          if (error instanceof DrawingIncompleteError) {
            // The sheet changed since it was drawn here: ask with the server's
            // own words.
            setPending({
              format,
              sheetId: activeSheetId,
              reason: error.message,
            });
            return;
          }
          setActionError(
            error instanceof Error
              ? error.message
              : `The drawing could not be exported to ${format.toUpperCase()}.`,
          );
        } finally {
          setExporting(false);
        }
      })();
    },
    [hasLayout, exporting, drawingId, activeSheetId, inTurn],
  );

  // Nothing goes missing from a print unannounced (DRAW-ERROR-PRINTS): a sheet
  // with a lost dimension or a failed view is exported only once the user has
  // been told what it would leave off. The server holds the same line.
  const requestExport = useCallback(
    (format: DrawingExportFormat) => {
      void inTurn((now) => now.version === shownVersion).then((current) => {
        // The sheet on screen is being replaced: the server draws the newest, and
        // says itself what it would leave off.
        const reason = current ? printGapReason(composed) : null;
        if (reason !== null) {
          setPending({ format, sheetId: activeSheetId, reason });
        } else if (format === "svg" && current) writeSvg();
        else runServerExport(format);
      });
    },
    [composed, shownVersion, activeSheetId, inTurn, writeSvg, runServerExport],
  );
  const confirmExport = useCallback(() => {
    if (pending === null) return;
    setPending(null);
    if (pending.format === "svg") writeSvg();
    else runServerExport(pending.format, true);
  }, [pending, writeSvg, runServerExport]);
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
    if (!hasLayout || exporting) return;
    setExporting(true);
    setActionError(null);
    void (async () => {
      try {
        await inTurn(() => undefined);
        const { blob, filename } = await exportDrawingMaterialsCsv(
          drawingId,
          activeSheetId,
        );
        downloadBlob(blob, filename);
      } catch (error) {
        setActionError(
          error instanceof Error
            ? error.message
            : "The materials list could not be written as CSV.",
        );
      } finally {
        setExporting(false);
      }
    })();
  }, [hasLayout, exporting, drawingId, activeSheetId, inTurn]);

  return {
    sheetSvgRef,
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
