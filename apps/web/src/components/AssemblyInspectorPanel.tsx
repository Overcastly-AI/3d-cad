/**
 * The assembly's right-hand instrument: one floating panel, three views toggled
 * by a quiet segmented control — SOLVE (the DRO/solve title block + combined
 * mass), PARTS (the bill-of-materials schedule), and CLASH (the interference
 * report). Below the view sits the EXPORT strip, always present, so the whole
 * solved assembly writes to STEP/STL from the same title block a part exports
 * from (one export language). Every view is a title-block instrument cut from
 * the same primitives; the toggle keeps the viewport the hero (no stack of
 * floating panels crowding the frame). The BOM + clash reads are owned by the
 * workspace and passed down, so switching views never refetches.
 */
import { SegmentedControl } from "@loft/design";

import type { AssemblyBomResponse } from "../api/bom";
import type { AssemblySolve } from "../features/assemblySolve";
import type {
  EvaluateAssemblyResult,
  InstanceResponse,
  InterferenceResult,
  MateResponse,
} from "../api/assemblies";
import { AssemblyBomPanel } from "./AssemblyBomPanel";
import { AssemblyClashPanel } from "./AssemblyClashPanel";
import { CutListPanel } from "./CutListPanel";
import type { NestedPart } from "../assembly/subAssemblies";
import type { SubFaultNote } from "../assembly/subFaults";
import { AssemblyInspector } from "./AssemblyInspector";
import { ExportRow } from "./ExportRow";
import type { FloatingPanelProps } from "./FloatingPanel";
import type { ExportedFile, ExportFormat } from "../api/exportPart";
import type { AssemblyExportGate } from "../features/assemblyExport";

export type InspectorView = "solve" | "bom" | "cut" | "clash";

/**
 * The floating panel the inspector sits in. The cut list's seven columns (with
 * its prices, CUT-LIST-PRICES) take the Parameters table's width; the other
 * views keep the inspector's.
 */
export function inspectorPanelProps(
  view: InspectorView,
): Omit<FloatingPanelProps, "children"> {
  return {
    side: "right",
    title: "Inspect",
    id: "inspector",
    width: view === "cut" ? "parameters" : "inspector",
  };
}

export interface AssemblyInspectorPanelProps {
  view: InspectorView;
  onViewChange: (view: InspectorView) => void;
  evaluation: EvaluateAssemblyResult | undefined;
  /** What may be CLAIMED about that evaluation — see `AssemblyInspectorProps`. */
  solve: AssemblySolve;
  bom: AssemblyBomResponse | undefined;
  bomLoading: boolean;
  bomError: Error | null;
  /**
   * The graph's instances — the clash view's balloon numbers + names, and the
   * SOLVE view's names for any component the mass roll-up could not weigh.
   */
  instances: readonly InstanceResponse[];
  /**
   * The graph's mates, in panel order — the SOLVE view names the offenders a
   * conflict/redundancy diagnosis reports by the tag the tree prints on the
   * row (MATEUI-1), and offers to remove them from where the message is read.
   */
  mates: readonly MateResponse[];
  /** Remove a mate the diagnosis named — the tree panel's own handler. */
  onDeleteMate: (mate: MateResponse) => void;
  /** Sub-assemblies whose own mates failed, named. */
  subFaults?: readonly SubFaultNote[];
  /** A graph write is in flight; the diagnosis's remove actions are inert. */
  busy: boolean;
  /** The last interference check's result, or null before the first run. */
  clashResult: InterferenceResult | null;
  clashBusy: boolean;
  clashError: string | null;
  /** Export the solved assembly as one file; undefined disables the strip. */
  exporter: (format: ExportFormat) => Promise<ExportedFile>;
  /** Why export is inert (no body to write), or undefined when ready. */
  exportDisabledReason?: string;
  /** Partial (a mate or joint did not solve) — the strip says so and asks. */
  exportGate?: AssemblyExportGate;
  /** Parts inside sub-assemblies, by occurrence id (clash names). */
  nested?: ReadonlyMap<string, NestedPart>;
  /** Screws too short for their nut, by library part: the BOM says so. */
  shortDocumentIds?: ReadonlyMap<string, number>;
  /** Part documents that failed to build: the BOM flags their lines. */
  failedDocumentIds?: ReadonlySet<string>;
  /** The assembly, for its cut list (all levels, times quantity). */
  assemblyId: string;
  /** Changes when the assembly or any part in it does: the cut list refetches. */
  cutListRevision: string | undefined;
}

const VIEW_OPTIONS = [
  {
    value: "solve" as const,
    label: "Solve",
    "data-testid": "inspector-view-solve",
  },
  {
    value: "bom" as const,
    label: "Parts",
    "data-testid": "inspector-view-bom",
  },
  {
    value: "cut" as const,
    label: "Cut list",
    "data-testid": "inspector-view-cut-list",
  },
  {
    value: "clash" as const,
    label: "Clash",
    "data-testid": "inspector-view-clash",
  },
];

export function AssemblyInspectorPanel({
  view,
  onViewChange,
  evaluation,
  solve,
  bom,
  bomLoading,
  bomError,
  instances,
  mates,
  onDeleteMate,
  subFaults,
  busy,
  clashResult,
  clashBusy,
  clashError,
  exporter,
  exportDisabledReason,
  exportGate,
  nested,
  failedDocumentIds,
  shortDocumentIds,
  assemblyId,
  cutListRevision,
}: AssemblyInspectorPanelProps) {
  return (
    <div className="flex w-full flex-col gap-3">
      <SegmentedControl
        label="View"
        value={view}
        onChange={onViewChange}
        options={VIEW_OPTIONS}
        className="px-0.5"
      />
      {view === "solve" ? (
        <AssemblyInspector
          evaluation={evaluation}
          solve={solve}
          instances={instances}
          mates={mates}
          onDeleteMate={onDeleteMate}
          subFaults={subFaults}
          busy={busy}
        />
      ) : view === "bom" ? (
        <AssemblyBomPanel
          bom={bom}
          loading={bomLoading}
          error={bomError}
          failedDocumentIds={failedDocumentIds}
          shortDocumentIds={shortDocumentIds}
        />
      ) : view === "cut" ? (
        <CutListPanel
          kind="assembly"
          documentId={assemblyId}
          revision={cutListRevision}
        />
      ) : (
        <AssemblyClashPanel
          instances={instances}
          nested={nested}
          result={clashResult}
          busy={clashBusy}
          error={clashError}
        />
      )}
      {/* The EXPORT strip is a STICKY footer: a long clash schedule (or BOM)
          scrolls under it inside the panel's overflow, but export stays pinned
          to the fold and always reachable. `-mt-3 pt-3` reclaims the flex gap as
          a bg-anvil buffer so scrolling rows never bleed through above it. */}
      <div className="sticky bottom-0 z-10 -mt-3 bg-anvil pt-3">
        <ExportRow
          testIdPrefix="assembly-export"
          exporter={exporter}
          disabledReason={exportDisabledReason}
          statusLabel={exportGate?.statusLabel}
          notice={
            exportGate?.notice == null
              ? null
              : { text: exportGate.notice, tone: "flag" }
          }
          state={exportGate?.state}
          confirmReason={exportGate?.confirmReason ?? null}
          confirmLabel={exportGate?.confirmLabel ?? null}
        />
      </div>
    </div>
  );
}
