/**
 * The part workspace's right rail (the left one is `PartBrowserRail`). Split out of `PartPage.tsx`
 * (SPLIT-PARTPAGE); behaviour unchanged.
 */
import { Panel } from "@loft/design";

import { BodyInspector } from "../../components/BodyInspector";
import { ChromeRail } from "../../components/ChromeRail";
import { CutListPanel } from "../../components/CutListPanel";
import { FloatingPanel } from "../../components/FloatingPanel";
import { ParametersPanel } from "../../components/ParametersPanel";
import { PartExportControls } from "../../components/PartExportControls";
import type { PartDocument } from "./usePartDocument";
import type { ViewportState } from "./useViewportState";
import type { PartBody } from "./usePartBody";
import type { MaterialControls } from "./useMaterialControls";
import type { PartVersions } from "./usePartVersions";
import type { PartParameters } from "./usePartParameters";
import type { CutListToggle } from "./useCutListToggle";
import { AppearancePanel } from "../../components/AppearancePanel";
import { SectionPanel } from "../../components/SectionPanel";
import type { BodyInfo } from "../../features/bodies";
import type { DatumPlaneOption } from "../../sketch/plane";
import type { SectionView } from "./useSectionView";
import type { Appearances } from "./useAppearances";

/**
 * The right rail: the Parameters panel when it is open, over the inspector
 * (mass properties, material, EXPORT) or, with no body yet, the EXPORT strip
 * alone. Parameters sits ABOVE the inspector so a change to a value and the
 * mass it moves are read in one column.
 */
export function InspectorRail({
  viewportState,
  partDocument,
  partBody,
  materialPanel,
  partVersions,
  partParameters,
  cutList,
  sectionView,
  appearances,
  bodies = [],
  datums = [],
}: {
  viewportState: Pick<
    ViewportState,
    "showInspector" | "build" | "showExportOnly"
  >;
  partDocument: Pick<PartDocument, "partId" | "lengthUnit" | "tree">;
  partBody: Pick<PartBody, "bodyProperties">;
  materialPanel: Pick<MaterialControls, "materialControls">;
  partVersions: Pick<PartVersions, "openPanel">;
  partParameters: PartParameters;
  cutList: Pick<CutListToggle, "open">;
  /** The section view (benchmark 2026-12, item 11); its panel shows while on. */
  sectionView?: SectionView;
  /** The Appearance panel's state and write. */
  appearances?: Appearances;
  bodies?: readonly BodyInfo[];
  datums?: readonly DatumPlaneOption[];
}) {
  const { showInspector, build, showExportOnly } = viewportState;
  const { partId, lengthUnit, tree } = partDocument;
  const { bodyProperties } = partBody;
  const { materialControls } = materialPanel;
  const versionActions = { onShowVersions: partVersions.openPanel };
  return (
    <>
      <ChromeRail side="right">
        {sectionView?.active ? (
          <FloatingPanel side="right" title="Section" id="section" holds>
            <SectionPanel
              source={sectionView.source}
              offsetMm={sectionView.offsetMm}
              flip={sectionView.flip}
              datums={datums}
              sweepMm={sectionView.sweepMm}
              unresolved={sectionView.unresolved}
              pickingFace={sectionView.pickingFace}
              facePickRefusal={sectionView.facePickRefusal}
              documentUnit={lengthUnit}
              onSource={sectionView.setSource}
              onOffset={sectionView.setOffset}
              onFlip={sectionView.setFlip}
              onTogglePickFace={sectionView.togglePickFace}
              onClose={sectionView.close}
            />
          </FloatingPanel>
        ) : null}
        {appearances?.open ? (
          <FloatingPanel side="right" title="Appearance" id="appearance" holds>
            <AppearancePanel
              bodies={bodies.map((body) => ({
                id: body.baseFeatureId,
                label: body.label,
              }))}
              appearances={appearances.appearances}
              busy={appearances.busy}
              error={appearances.error}
              onApply={appearances.apply}
              onClose={appearances.close}
              faces={appearances.faces}
            />
          </FloatingPanel>
        ) : null}
        {partParameters.panelOpen ? (
          <FloatingPanel
            side="right"
            title="Parameters"
            id="parameters"
            width="parameters"
            holds
          >
            <ParametersPanel
              rows={partParameters.rows}
              stored={partParameters.stored}
              documentUnit={lengthUnit}
              loadError={partParameters.loadError}
              error={partParameters.error}
              stale={partParameters.stale}
              saving={partParameters.saving}
              blockedReason={partParameters.blockedReason}
              refreshFailed={partParameters.refreshFailed}
              onReload={partParameters.reload}
              focusRowId={partParameters.focusRowId}
              onCommitCell={partParameters.commitCell}
              onUnitChange={partParameters.setUnit}
              onAdd={partParameters.addRow}
              onDelete={partParameters.deleteRow}
              onRetry={partParameters.retry}
              onClose={partParameters.closePanel}
            />
          </FloatingPanel>
        ) : null}
        {cutList.open ? (
          // A full-height takeoff view (CUT-LIST-PANEL), as Chief Architect's
          // Materials List and Fusion's BOM open: wide enough for every
          // column and the Total, its left edge drags wider, and the
          // inspector below gives way to its floor.
          <FloatingPanel
            side="right"
            title="Cut list"
            id="cut-list"
            width="cut-list"
            resizable
          >
            <CutListPanel
              kind="part"
              documentId={partId}
              revision={tree.data?.tree_version}
            />
          </FloatingPanel>
        ) : null}
        {showInspector ? (
          // The EXPORT strip is PINNED under the panel, not trailing the
          // scrolling readouts: the panel's height is clamped (it clears the
          // reference cube), so whatever sits last in the column is whatever
          // goes under the fold — and on a 1366x768 frame that was the strip
          // plus the sentence warning that the file will be marked *partial*
          // (UI-REVIEW 2026-07-30 P1, a regression of the 48px timeline).
          // Mass properties scroll; the actions never move.
          <FloatingPanel
            side="right"
            title="Inspector"
            id="inspector"
            // Under the full-height Cut list it gives way to its floor.
            yields={cutList.open}
            footer={
              <Panel className="border-t-0">
                <PartExportControls
                  partId={partId}
                  build={build}
                  versionActions={versionActions}
                />
              </Panel>
            }
          >
            <BodyInspector
              properties={bodyProperties}
              build={build}
              material={materialControls}
            />
          </FloatingPanel>
        ) : showExportOnly ? (
          // No body yet (a sketch-only or rolled-back tree), but the part is
          // modeled enough to have a tree — offer the EXPORT strip in its
          // honest disabled state so the affordance is discoverable.
          <FloatingPanel
            side="right"
            title="Export"
            id="inspector"
            yields={cutList.open}
          >
            <aside
              className="w-full"
              aria-label="Part export"
              data-testid="part-export-idle"
            >
              <Panel>
                <PartExportControls
                  partId={partId}
                  build={build}
                  versionActions={versionActions}
                />
              </Panel>
            </aside>
          </FloatingPanel>
        ) : null}
      </ChromeRail>
    </>
  );
}
