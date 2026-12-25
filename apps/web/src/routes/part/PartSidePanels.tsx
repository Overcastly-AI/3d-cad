/**
 * The part workspace's right rail (the left one is `PartBrowserRail`). Split out of `PartPage.tsx`
 * (SPLIT-PARTPAGE); behaviour unchanged.
 */
import { BodyInspector } from "../../components/BodyInspector";
import { ChromeRail } from "../../components/ChromeRail";
import { CutListPanel } from "../../components/CutListPanel";
import { FloatingPanel } from "../../components/FloatingPanel";
import { ParametersPanel } from "../../components/ParametersPanel";
import type { PartDocument } from "./usePartDocument";
import type { ViewportState } from "./useViewportState";
import type { PartBody } from "./usePartBody";
import type { MaterialControls } from "./useMaterialControls";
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
 * (mass properties, material). Parameters sits ABOVE the inspector so a change to a value and the
 * mass it moves are read in one column.
 */
export function InspectorRail({
  viewportState,
  partDocument,
  partBody,
  materialPanel,
  partParameters,
  cutList,
  sectionView,
  appearances,
  bodies = [],
  datums = [],
}: {
  viewportState: Pick<ViewportState, "showInspector" | "build">;
  partDocument: Pick<PartDocument, "partId" | "lengthUnit" | "tree">;
  partBody: Pick<PartBody, "bodyProperties">;
  materialPanel: Pick<MaterialControls, "materialControls">;
  partParameters: PartParameters;
  cutList: Pick<CutListToggle, "open">;
  /** The section view (benchmark 2026-12, item 11); its panel shows while on. */
  sectionView?: SectionView;
  /** The Appearance panel's state and write. */
  appearances?: Appearances;
  bodies?: readonly BodyInfo[];
  datums?: readonly DatumPlaneOption[];
}) {
  const { showInspector, build } = viewportState;
  const { partId, lengthUnit, tree } = partDocument;
  const { bodyProperties } = partBody;
  const { materialControls } = materialPanel;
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
          <FloatingPanel
            side="right"
            title="Inspector"
            id="inspector"
            // Under the full-height Cut list it gives way to its floor.
            yields={cutList.open}
          >
            <BodyInspector
              properties={bodyProperties}
              build={build}
              material={materialControls}
            />
          </FloatingPanel>
        ) : null}
      </ChromeRail>
    </>
  );
}
