/**
 * The part workspace's right rail (the left one is `PartBrowserRail`). Split out of `PartPage.tsx`
 * (SPLIT-PARTPAGE); behaviour unchanged.
 */
import { useEffect, useRef } from "react";

import { closeOutput, useOutputHold } from "../../features/output";
import { BodyInspector, BodyStatus } from "../../components/BodyInspector";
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
import { MaterialPicker } from "../../components/MaterialPicker";
import { SectionPanel } from "../../components/SectionPanel";
import { type BodyInfo, bodyPickLabel } from "../../features/bodies";
import type { DatumPlaneOption } from "../../sketch/plane";
import type { SectionView } from "./useSectionView";
import { PartSubjectCard } from "../../components/inspector/PartSubjectCard";
import { usePluginCatalog } from "./usePluginCatalog";
import type { PartSelection } from "./usePartSelection";
import type { Appearances } from "./useAppearances";

/**
 * The right rail: the Parameters panel when it is open, over the inspector
 * (what is selected, else the whole part). Parameters sits ABOVE the inspector so a change to a value and the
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
  selection,
  bodies = [],
  datums = [],
}: {
  viewportState: Pick<ViewportState, "showInspector" | "build">;
  partDocument: Pick<PartDocument, "partId" | "lengthUnit" | "tree" | "part">;
  partBody: Pick<PartBody, "bodyProperties">;
  materialPanel: Pick<MaterialControls, "materialControls">;
  partParameters: PartParameters;
  cutList: Pick<CutListToggle, "open">;
  /** The section view (benchmark 2026-12, item 11); its panel shows while on. */
  sectionView?: SectionView;
  /** The material picker's state and writes. */
  appearances: Appearances;
  /** What is selected, and what can be done with it from here. */
  selection: PartSelection;
  bodies?: readonly BodyInfo[];
  datums?: readonly DatumPlaneOption[];
}) {
  const { showInspector, build } = viewportState;
  const { partId, lengthUnit, tree } = partDocument;
  const { bodyProperties } = partBody;
  const { materialControls } = materialPanel;
  const { catalog: plugins } = usePluginCatalog();
  const { subject } = selection;
  const material = {
    ...materialControls,
    onOpenPicker: (body: string | null) =>
      appearances.openOn("material", { bodies: body === null ? null : [body] }),
  };
  // One of these was asked for while the Output drawer stood in their place.
  const asked = [
    partParameters.panelOpen,
    sectionView?.active === true,
    cutList.open,
  ].filter(Boolean).length;
  const before = useRef(asked);
  useEffect(() => {
    if (asked > before.current) closeOutput();
    before.current = asked;
  }, [asked]);
  useOutputHold(appearances.open ? "Close the material picker first" : null);
  const isWhole = subject.is === "body" && bodies.length === 1;
  return (
    <>
      {appearances.open ? (
        <MaterialPicker
          bodies={bodies.map((body) => ({
            id: body.baseFeatureId,
            label: bodyPickLabel(body),
          }))}
          appearances={appearances}
          material={materialControls}
        />
      ) : null}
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
            footer={<BodyStatus build={build} />}
          >
            <BodyInspector
              name={partDocument.part.data?.name ?? "Part"}
              properties={bodyProperties}
              build={build}
              material={material}
              selectedIsWhole={isWhole}
              selected={
                subject.is === "part" ? null : (
                  <PartSubjectCard
                    subject={subject}
                    madeBy={selection.madeBy}
                    madeFaces={selection.madeFaces}
                    features={tree.data?.features ?? []}
                    plugins={plugins}
                    build={build}
                    material={material}
                    faces={appearances.faces}
                    isWhole={isWhole}
                    onSelect={selection.select}
                    onEdit={selection.edit}
                    onClear={selection.clear}
                    onFaceLook={(faces) =>
                      appearances.openOn("appearance", { faces })
                    }
                    onSketch={selection.sketchOn}
                    onHole={selection.hole}
                  />
                )
              }
            />
          </FloatingPanel>
        ) : null}
      </ChromeRail>
    </>
  );
}
