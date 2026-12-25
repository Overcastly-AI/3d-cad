/**
 * The drawing command band — the full-width surface under the brand bar, the
 * sibling of the assembly command band. It carries the ONE signature action of
 * this workspace: drop the standard four views (front / top / right + iso) onto
 * the sheet. The SOURCE — a part or an assembly — and the scale are chosen here
 * before layout; after it the sheet's size and scale stay live and the action
 * re-projects that source against its current tip (functional, never
 * decorative — design mandate 3a). Chrome recedes; the sheet is the hero.
 */
import {
  Button,
  FlatPatternIcon,
  HouseSetIcon,
  RectIcon,
  SectionIcon,
  SelectField,
  SheetExportIcon,
  ToolButton,
  ToolGroup,
} from "@loft/design";

import {
  AUTO_SCALE,
  SCALE_OPTIONS,
  sheetSizeLabel,
  sheetSizeOptions,
} from "../drawing/layout";
import { parseScale, scaleChoices } from "../drawing/setup";
import {
  SOURCE_GROUP_LABEL,
  SOURCE_KIND_LABEL,
  type DrawingSourceOption,
} from "../drawing/source";
import { HistoryGroup, type HistoryGroupProps } from "./HistoryGroup";
import type {
  RefDocumentKind,
  SheetResponse,
  SheetSize,
} from "../api/drawings";

type SheetOrientation = SheetResponse["orientation"];

export interface DrawingCommandBandProps {
  /**
   * What this sheet can draft — parts AND assemblies (§7). One picker over both
   * registers, grouped by kind; the value is the bare document id (see
   * `drawing/source.ts` for why it is never a `kind:id` composite).
   */
  sources: readonly DrawingSourceOption[];
  selectedSourceId: string | null;
  onSelectSource: (sourceId: string) => void;
  /**
   * The kind of the chosen (pre-layout) or drafted (post-layout) source. Flat
   * pattern and section are PART verbs — an unfold and a datum-plane cut are
   * statements about one body — so they stay honestly disabled, with the
   * reason, on an assembly sheet rather than failing at the server.
   */
  sourceKind: RefDocumentKind;
  scaleValue: string;
  onSelectScale: (value: string) => void;
  /** The sheet's size and scale: before layout what the next one will use, after it
   * the sheet's own, changed in place. */
  sizeValue: SheetSize;
  onSelectSize: (value: SheetSize) => void;
  /**
   * The paper the next layout will actually make — the content-led proposal
   * before layout, the persisted sheet's own orientation after. The size picker
   * states THIS paper's extents (REACH-3-FLOW): "A4 · 297 × 210 mm" beside a
   * proposal about to make a 210 × 297 sheet names the wrong paper at the
   * moment the user is choosing it.
   */
  paperOrientation: SheetOrientation;
  /**
   * The scale that paper earns for the chosen source, or null when nothing was
   * measured. Engraved on the layout tool's caption so the proposal is legible
   * BEFORE the click, not discovered after it.
   */
  paperScale: string | null;
  /** True once the standard views have been laid out on the sheet. */
  hasLayout: boolean;
  /** Ask for the size or the scale at which the views fit; the page shows it. */
  fit?: { open: boolean; onToggle: () => void };
  /** True when the laid-out sheet is a flat-pattern (sheet-metal) sheet. */
  isFlatPattern?: boolean;
  /** Name of the part/assembly the sheet drafts (a readout after layout). */
  draftedSourceName: string | null;
  onLayout: () => void;
  /** Unfold the selected part's flat pattern onto a lone-view sheet (§7). */
  onFlatPattern: () => void;
  /** Toggle the section-view author (pick a cutting plane + flip; §1). */
  onToggleSection: () => void;
  /** True while the section-view author panel is open. */
  sectionOpen: boolean;
  /**
   * The laid-out sheet's Section tool: draw a cutting line on a view (any
   * offset, through a hole centre) and the section lands on this sheet.
   */
  sectionLine?: {
    armed: boolean;
    enabled: boolean;
    onToggle: () => void;
  };
  /**
   * Lay out the house set (HOUSE-DRAWINGS): the plan, the four elevations and
   * the materials list, each on its own sheet. A part verb, like Flat pattern.
   */
  onHouseSet?: (() => void) | undefined;
  /** The active sheet carries a materials list (its CSV downloads). */
  isMaterialsSheet?: boolean;
  /** Download the materials list as CSV (the yard order's lines). */
  onExportCsv?: () => void;
  onReproject: () => void;
  /** Serialize the laid-out sheet to a downloadable `.svg` (#5). */
  onExportSvg: () => void;
  /** Server-compose the laid-out sheet to a downloadable `.pdf` (DE-2). */
  onExportPdf: () => void;
  /** Server-compose the laid-out sheet to a downloadable `.dxf` (DE-3). */
  onExportDxf: () => void;
  /** True while a server-composed export (PDF or DXF) is in flight. */
  exporting: boolean;
  busy: boolean;
  /** Undo / redo, as in the part and assembly bands (`useDrawingHistory`). */
  history: Omit<HistoryGroupProps, "ready">;
}

export function DrawingCommandBand({
  sources,
  selectedSourceId,
  onSelectSource,
  sourceKind,
  scaleValue,
  onSelectScale,
  sizeValue,
  onSelectSize,
  paperOrientation,
  paperScale,
  hasLayout,
  fit,
  isFlatPattern = false,
  draftedSourceName,
  onLayout,
  onFlatPattern,
  onToggleSection,
  sectionOpen,
  sectionLine,
  onHouseSet,
  isMaterialsSheet = false,
  onExportCsv,
  onReproject,
  onExportSvg,
  onExportPdf,
  onExportDxf,
  exporting,
  busy,
  history,
}: DrawingCommandBandProps) {
  const noSources = sources.length === 0;
  // Grouped so the cell says WHICH REGISTER a name comes from — two documents
  // can share a name across the parts and assemblies registers, and "Gearbox"
  // alone cannot tell you which one this sheet will project.
  const sourceOptions = sources.map((source) => ({
    value: source.id,
    label: source.name,
    group: SOURCE_GROUP_LABEL[source.kind],
  }));
  // Auto first: the layout picks the largest standard scale whose views fit
  // the sheet, and the option names the one it will pick.
  const sheetScale = hasLayout ? parseScale(scaleValue) : null;
  const scaleOptions =
    sheetScale !== null
      ? scaleChoices(sheetScale)
      : [
          {
            value: AUTO_SCALE,
            label: paperScale === null ? "Auto" : `Auto (${paperScale})`,
          },
          ...SCALE_OPTIONS.map((s) => ({ value: s.value, label: s.label })),
        ];
  const sizeOptions = sheetSizeOptions(paperOrientation).map((s) => ({
    value: s.value,
    label: s.label,
  }));
  // What the signature action is about to make, in the words the sheet header
  // will then read back. Portrait only ever appears because the SOURCE argued
  // for it, so naming it here is the proposal being visible from the state the
  // user is in — not a decoration (mandate 3a).
  const paperNote = `${sheetSizeLabel(sizeValue)} ${paperOrientation}${
    paperScale === null ? "" : ` at ${paperScale}`
  }`;
  const canLayout = !hasLayout && selectedSourceId !== null && !busy;
  const layoutReason = hasLayout
    ? "Views already laid out"
    : noSources
      ? "Create a part or assembly first"
      : selectedSourceId === null
        ? "Choose a source first"
        : undefined;
  // An assembly source keeps Lay out; it loses the two part-only verbs, and
  // says so where the user is about to reach for them.
  const partOnlyReason =
    layoutReason ??
    (sourceKind === "assembly" ? "Choose a part source" : undefined);
  const canPartOnly = canLayout && sourceKind === "part";

  return (
    <div className="flex items-stretch divide-x divide-hairline">
      <HistoryGroup ready {...history} />
      <div className="flex items-center gap-3 px-3">
        {hasLayout ? (
          <Readout
            label={SOURCE_KIND_LABEL[sourceKind]}
            value={draftedSourceName ?? "—"}
            testId="drawing-part-readout"
          />
        ) : (
          // The testid stays `drawing-part-select` — the cell WIDENED from
          // parts to every source a view can reference, and renaming the hook
          // would have broken twenty green specs to say the same thing.
          <SelectField
            label="Source"
            options={sourceOptions}
            value={selectedSourceId ?? ""}
            disabled={noSources || busy}
            data-testid="drawing-part-select"
            className="w-[11rem]"
            onChange={(event) => onSelectSource(event.currentTarget.value)}
          />
        )}
        <SelectField
          label="Size"
          options={sizeOptions}
          value={sizeValue}
          disabled={busy}
          data-testid="drawing-size-select"
          className="w-[10rem]"
          onChange={(event) =>
            onSelectSize(event.currentTarget.value as SheetSize)
          }
        />
        <div className="flex items-end gap-2">
          <SelectField
            label="Scale"
            options={scaleOptions}
            value={scaleValue}
            disabled={busy}
            data-testid="drawing-scale-select"
            className="w-[6rem]"
            onChange={(event) => onSelectScale(event.currentTarget.value)}
          />
          {hasLayout && fit !== undefined ? (
            <Button
              type="button"
              aria-expanded={fit.open}
              title="Find a sheet size or a scale at which nothing overlaps"
              data-testid="drawing-fit"
              onClick={fit.onToggle}
            >
              Fit
            </Button>
          ) : null}
        </div>
      </div>
      <ToolGroup eyebrow="Sheet">
        {hasLayout ? (
          <ToolButton
            icon={<RectIcon />}
            label="Re-project"
            showLabel
            shortcut="L"
            disabled={busy}
            caption={
              busy
                ? "Projecting…"
                : isFlatPattern
                  ? "Refresh the flat pattern from the part"
                  : "Refresh views from the part"
            }
            data-testid="drawing-reproject"
            onClick={onReproject}
          />
        ) : null}
        {hasLayout && sectionLine !== undefined ? (
          <ToolButton
            icon={<SectionIcon />}
            label="Section view"
            showLabel
            shortcut="S"
            active={sectionLine.armed}
            disabled={busy || !sectionLine.enabled}
            caption={
              sectionLine.enabled
                ? sectionLine.armed
                  ? "Click a view, then click again to set the cutting line"
                  : "Draw a cutting line on a view"
                : "This sheet already has its section"
            }
            data-testid="drawing-section-tool"
            onClick={sectionLine.onToggle}
          />
        ) : null}
        {hasLayout ? null : (
          <>
            <ToolButton
              icon={<RectIcon />}
              label="Lay out standard views"
              showLabel
              shortcut="L"
              disabled={!canLayout}
              caption={
                layoutReason ??
                (busy
                  ? "Projecting…"
                  : `Front · Top · Right · Iso — on ${paperNote}`)
              }
              data-testid="drawing-autolayout"
              data-paper={`${paperOrientation}${paperScale === null ? "" : ` ${paperScale}`}`}
              onClick={onLayout}
            />
            <ToolButton
              icon={<FlatPatternIcon />}
              label="Flat pattern"
              showLabel
              shortcut="F"
              disabled={!canPartOnly}
              caption={
                partOnlyReason ??
                (busy ? "Unfolding…" : "Unfold a sheet-metal blank")
              }
              data-testid="drawing-flat-pattern"
              onClick={onFlatPattern}
            />
            <ToolButton
              icon={<SectionIcon />}
              label="Section view"
              showLabel
              shortcut="S"
              active={sectionOpen}
              disabled={!canPartOnly}
              caption={
                partOnlyReason ?? (busy ? "Cutting…" : "Cut on a datum plane")
              }
              data-testid="drawing-section"
              onClick={onToggleSection}
            />
            {onHouseSet !== undefined ? (
              <ToolButton
                icon={<HouseSetIcon />}
                label="House set"
                showLabel
                shortcut="H"
                disabled={!canPartOnly}
                caption={
                  partOnlyReason ??
                  (busy
                    ? "Laying out the set…"
                    : "Plan · four elevations · materials list — ANSI B at 1:48")
                }
                data-testid="drawing-house-set"
                onClick={onHouseSet}
              />
            ) : null}
          </>
        )}
      </ToolGroup>
      {/* Export outranks the sheet verbs (see `CreateStrip.tsx`): these cells
          are distinguished by their FORMAT, and a format is an identifier the
          glyph cannot spell. The Sheet group stays at the default. */}
      <ToolGroup eyebrow="Export" labelPriority={40}>
        <ToolButton
          icon={<SheetExportIcon />}
          label="Export SVG"
          showLabel
          shortcut="E"
          // Enabled only once the sheet has laid-out views — an honest disabled
          // state (with a reason) when there is nothing to download yet.
          disabled={!hasLayout || busy}
          caption={
            !hasLayout
              ? "Lay out the views first"
              : busy
                ? "Projecting…"
                : "Download the sheet as .svg"
          }
          data-testid="drawing-export-svg"
          onClick={onExportSvg}
        />
        <ToolButton
          icon={<SheetExportIcon />}
          label="Export PDF"
          showLabel
          shortcut="P"
          // The server-composed shop deliverable: enabled only once the sheet
          // has views, and while a compose is in flight (honest disabled state).
          disabled={!hasLayout || busy || exporting}
          caption={
            !hasLayout
              ? "Lay out the views first"
              : exporting
                ? "Composing…"
                : busy
                  ? "Projecting…"
                  : "Download the sheet as .pdf"
          }
          data-testid="drawing-export-pdf"
          onClick={onExportPdf}
        />
        <ToolButton
          icon={<SheetExportIcon />}
          label="Export DXF"
          showLabel
          shortcut="D"
          // The interchange deliverable — real CAD entities the shop's tools
          // reopen. Server-composed like PDF: enabled only once the sheet has
          // views, and honestly disabled while a compose is in flight.
          disabled={!hasLayout || busy || exporting}
          caption={
            !hasLayout
              ? "Lay out the views first"
              : exporting
                ? "Composing…"
                : busy
                  ? "Projecting…"
                  : "Download the sheet as .dxf"
          }
          data-testid="drawing-export-dxf"
          onClick={onExportDxf}
        />
        {/* A materials sheet's list as CSV (HOUSE-DRAWINGS): the yard order a
            spreadsheet or a yard's portal takes, line for line the sheet. */}
        {isMaterialsSheet && onExportCsv !== undefined ? (
          <ToolButton
            icon={<SheetExportIcon />}
            label="Export CSV"
            showLabel
            disabled={busy || exporting}
            caption={
              exporting ? "Composing…" : "Download the materials list as .csv"
            }
            data-testid="drawing-export-csv"
            onClick={onExportCsv}
          />
        ) : null}
      </ToolGroup>
    </div>
  );
}

/** A quiet label-over-value readout — the post-layout state of a picker. */
function Readout({
  label,
  value,
  testId,
}: {
  label: string;
  value: string;
  testId: string;
}) {
  return (
    <div className="flex flex-col justify-center">
      <span className="font-display text-2xs uppercase tracking-[0.16em] text-gauge">
        {label}
      </span>
      <span data-testid={testId} className="font-data text-sm text-mist">
        {value}
      </span>
    </div>
  );
}
