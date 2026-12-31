/** The drawing's header: name and document menu, and Output for the sheet. */
import { SheetExportIcon } from "@loft/design";

import { renameDrawing } from "../../api/drawings";
import { Breadcrumb } from "../../components/Breadcrumb";
import { DocumentMenu } from "../../components/header/DocumentMenu";
import { Output, type OutputFormat } from "../../components/OutputDrawer";
import { TopBar } from "../../components/TopBar";
import { printGapReason } from "../../drawing/printGaps";
import type { DrawingData } from "./useDrawingData";
import type { useDrawingExport } from "./useDrawingExport";
import type { InTurn } from "./useDrawingWrites";

const icon = <SheetExportIcon size={16} />;
const SHEET_FORMATS: readonly OutputFormat[] = [
  {
    format: "pdf",
    label: "PDF",
    description: "Printing and the shop floor",
    icon,
    shortcut: "P",
  },
  {
    format: "svg",
    label: "SVG",
    description: "Web pages and documents",
    icon,
    shortcut: "E",
  },
  {
    format: "dxf",
    label: "DXF",
    description: "Other CAD and cutting machines",
    icon,
    shortcut: "D",
  },
];
/** A materials sheet's yard order, line for line the sheet (HOUSE-DRAWINGS). */
const MATERIALS_CSV: OutputFormat = {
  format: "csv",
  label: "CSV",
  description: "The materials list, for a spreadsheet",
  icon,
};

export function DrawingHeader({
  drawingId,
  data: { drawingQuery, tree, hasLayout, isMaterialsSheet, composed },
  projecting,
  exports,
  inTurn,
  refresh,
}: {
  drawingId: string;
  data: Pick<
    DrawingData,
    "drawingQuery" | "tree" | "hasLayout" | "isMaterialsSheet" | "composed"
  >;
  /** The sheet is being drawn again. */
  projecting: boolean;
  exports: Pick<
    ReturnType<typeof useDrawingExport>,
    | "exporting"
    | "incompleteExport"
    | "handleExportSvg"
    | "handleExportPdf"
    | "handleExportDxf"
    | "handleExportCsv"
  >;
  inTurn: InTurn;
  refresh: () => Promise<unknown>;
}) {
  const asked = exports.incompleteExport;
  const gap = hasLayout ? printGapReason(composed) : null;
  const run: Record<string, () => void> = {
    svg: exports.handleExportSvg,
    pdf: exports.handleExportPdf,
    dxf: exports.handleExportDxf,
    csv: exports.handleExportCsv,
  };
  return (
    <TopBar
      actions={
        <Output
          testIdPrefix="drawing-export"
          family="sheet"
          formats={
            isMaterialsSheet ? [...SHEET_FORMATS, MATERIALS_CSV] : SHEET_FORMATS
          }
          blockedReason={
            !drawingQuery.isSuccess
              ? "Loading the drawing…"
              : !hasLayout
                ? "Lay out the views first"
                : projecting
                  ? "Projecting…"
                  : undefined
          }
          partial={gap !== null}
          statusLabel={gap === null ? undefined : "Partial"}
          notice={gap === null ? null : { text: gap, tone: "flag" }}
          state={!hasLayout ? "no-layout" : gap === null ? "ready" : "partial"}
          busy={exports.exporting}
          onExport={(format) => run[format]?.()}
          question={
            asked === null ? null : { ...asked, label: "Export without them" }
          }
          onAnswer={(write) => (write ? asked?.onConfirm() : asked?.onCancel())}
        />
      }
    >
      <Breadcrumb register="drawings" mode={hasLayout ? null : "Set up"}>
        <DocumentMenu
          name={tree?.drawing.name ?? "Drawing"}
          testId="drawing-name"
          renameBlocked={tree === undefined ? "Loading the drawing…" : null}
          // In turn with the sheet's own edits, so neither is out of date.
          onRename={(name) =>
            inTurn(async ({ version }) => {
              try {
                await renameDrawing(drawingId, name, version);
              } finally {
                await refresh();
              }
            })
          }
        />
      </Breadcrumb>
    </TopBar>
  );
}
