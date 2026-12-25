/**
 * The command band's two faces: the Create strip at rest, the Sketch strip
 * while sketching.
 * Split out of `PartPage.tsx` (SPLIT-PARTPAGE); behaviour unchanged.
 */

import { useEffect } from "react";

import { AddonSearchLine } from "../../components/AddonSearchLine";
import { BuildToolGroup } from "../../components/BuildToolGroup";
import { CommandSearchHost } from "../../components/CommandSearch";
import {
  CreateStrip,
  type CreateStripProps,
} from "../../components/CreateStrip";
import { SketchCommandSearch } from "../../components/SketchCommandSearch";
import type { PluginManifest } from "../../api/plugins";
import { offeredPlugins } from "../../features/addons";
import { useCommandActionStore } from "../../features/commandActions";
import { useAddons } from "../../settings/useAddons";
import { SketchStrip } from "../../components/SketchStrip";
import {
  commandEntries,
  PART_COMMANDS,
  viewActions,
} from "../../shortcuts/commands";
import { lastFirst, useLastCommandStore } from "../../shortcuts/lastCommand";
import { publishCommands } from "../../shortcuts/workspaceCommands";
import { useSketchStore } from "../../sketch/store";
import type { PartDocument } from "./usePartDocument";
import type { TimelineHistory } from "./useTimelineHistory";
import type { EditorSeat } from "./useEditorSeat";
import type { SketchEntry } from "./useSketchEntry";
import type { PickOverlays } from "./usePickOverlays";
import type { ActionFlags } from "./useActionFlags";
import type { WorkspaceActions } from "./useWorkspaceActions";
import type { FeatureOpeners } from "./useFeatureOpeners";
import type { RebuildNotices } from "./useRebuildNotices";
import type { PartBody } from "./usePartBody";
import type { FeatureCatalog } from "./useFeatureCatalog";
import type { FlatPatternExport } from "./useFlatPatternExport";
import type { MeasureSession } from "./useMeasureSession";
import type { ViewportState } from "./useViewportState";
import type { EditorRepick } from "./useEditorRepick";
import type { SketchPersistence } from "./useSketchPersistence";
import type { PickState } from "./usePickState";
import type { PartParameters } from "./usePartParameters";
import { partCommands, type PartSearchExtras } from "./partCommands";
import type { CutListToggle } from "./useCutListToggle";
import type { SectionView } from "./useSectionView";
import type { Appearances } from "./useAppearances";

export function PartCommandBand({
  partDocument,
  timelineHistory,
  editorSeat,
  sketchEntry,
  pickOverlays,
  actionFlags,
  workspaceActions,
  featureOpeners,
  rebuildNotices,
  partBody,
  featureCatalog,
  flatPatternExport,
  measureSession,
  viewportState,
  editorRepick,
  sketchPersistence,
  pickState,
  partParameters,
  cutList,
  sectionView,
  appearances,
  openCreateCombine,
  pluginCatalog,
  openCreatePlugin,
  partDrawing,
  search,
}: {
  partDocument: Pick<PartDocument, "mode" | "tree">;
  timelineHistory: Pick<
    TimelineHistory,
    "canUndo" | "canRedo" | "historyStep" | "triggerUndo" | "triggerRedo"
  >;
  editorSeat: Pick<
    EditorSeat,
    "rollbackBusy" | "scopeSubject" | "setSelectedFeatureId"
  >;
  sketchEntry: Pick<
    SketchEntry,
    "startSketch" | "authorOffsetPlane" | "togglePickFace"
  >;
  pickOverlays: Pick<PickOverlays, "bodyFeatureId" | "facePickRefusal">;
  actionFlags: Pick<
    ActionFlags,
    | "importing"
    | "flatPatternBusy"
    | "flatDxfBusy"
    | "offsetPlaneBusy"
    | "offsetPlaneError"
  >;
  workspaceActions: Pick<
    WorkspaceActions,
    "handleImportStep" | "toggleMeasure"
  >;
  featureOpeners: Pick<
    FeatureOpeners,
    | "openCreateDatum"
    | "openCreatePlaneAlongPath"
    | "openCreateExtrude"
    | "openCreateRevolve"
    | "openCreateSweep"
    | "openCreatePipe"
    | "openCreateRib"
    | "openCreateSketch3D"
    | "openCreateLoft"
    | "openCreateFillet"
    | "openCreateChamfer"
    | "openCreatePattern"
    | "openCreateShell"
    | "openCreateDraft"
    | "openCreateHole"
    | "openCreateMirror"
    | "openCreateBaseFlange"
    | "openCreateEdgeFlange"
    | "openCreateHem"
    | "openCreateCornerRelief"
  >;
  rebuildNotices: Pick<
    RebuildNotices,
    "hasSolvedSketch" | "hasSolvedSketch3D" | "canSweep" | "canLoft"
  >;
  partBody: Pick<PartBody, "hasBody">;
  featureCatalog: Pick<
    FeatureCatalog,
    | "isSheetMetal"
    | "hasOpenSketch"
    | "canCornerRelief"
    | "bodies"
    | "nextStep"
    | "datumPlaneOptions"
  >;
  flatPatternExport: Pick<
    FlatPatternExport,
    "openFlatPattern" | "exportFlatDxf"
  >;
  measureSession: Pick<MeasureSession, "measureActive">;
  viewportState: Pick<ViewportState, "activeCommand" | "partExport">;
  editorRepick: Pick<EditorRepick, "closeEditor">;
  sketchPersistence: Pick<
    SketchPersistence,
    "finishSketch" | "syncPending" | "syncError"
  >;
  pickState: Pick<
    PickState,
    "facePicking" | "facePlaneBusy" | "facePlaneError"
  >;
  partParameters: Pick<PartParameters, "panelOpen" | "togglePanel">;
  cutList: Pick<CutListToggle, "open" | "toggle">;
  sectionView?: Pick<SectionView, "active" | "toggle">;
  appearances?: Pick<Appearances, "open" | "toggle">;
  openCreateCombine: () => void;
  /** The installed plugins (the Build group), undefined while loading. */
  pluginCatalog?: readonly PluginManifest[] | undefined;
  openCreatePlugin?: (manifest: PluginManifest) => void;
  /** Draft this part on a new drawing (QA-PART-DRAWING-CMD). */
  partDrawing?: { drawingBusy: boolean; openDrawing: () => void };
  /** The tree's verbs for the `/` search; absent while a command is open. */
  search?: PartSearchExtras | undefined;
}) {
  const { mode, tree } = partDocument;
  // The tools of the add-ons that are on. Saved features read the whole catalog.
  const { addons, set: setAddon } = useAddons();
  const offered = offeredPlugins(pluginCatalog, addons);
  const { canUndo, canRedo, historyStep, triggerUndo, triggerRedo } =
    timelineHistory;
  const { rollbackBusy, scopeSubject, setSelectedFeatureId } = editorSeat;
  const { startSketch, authorOffsetPlane, togglePickFace } = sketchEntry;
  const { bodyFeatureId, facePickRefusal } = pickOverlays;
  const {
    importing,
    flatPatternBusy,
    flatDxfBusy,
    offsetPlaneBusy,
    offsetPlaneError,
  } = actionFlags;
  const { handleImportStep, toggleMeasure } = workspaceActions;
  const {
    openCreateDatum,
    openCreatePlaneAlongPath,
    openCreateExtrude,
    openCreateRevolve,
    openCreateSweep,
    openCreatePipe,
    openCreateRib,
    openCreateSketch3D,
    openCreateLoft,
    openCreateFillet,
    openCreateChamfer,
    openCreatePattern,
    openCreateShell,
    openCreateDraft,
    openCreateHole,
    openCreateMirror,
    openCreateBaseFlange,
    openCreateEdgeFlange,
    openCreateHem,
    openCreateCornerRelief,
  } = featureOpeners;
  const { hasSolvedSketch, hasSolvedSketch3D, canSweep, canLoft } =
    rebuildNotices;
  const { hasBody } = partBody;
  const {
    hasOpenSketch,
    isSheetMetal,
    canCornerRelief,
    bodies,
    nextStep,
    datumPlaneOptions,
  } = featureCatalog;
  const { openFlatPattern, exportFlatDxf } = flatPatternExport;
  const { measureActive } = measureSession;
  const { activeCommand, partExport } = viewportState;
  const { closeEditor } = editorRepick;
  const { finishSketch, syncPending, syncError } = sketchPersistence;
  const { facePicking, facePlaneBusy, facePlaneError } = pickState;
  const strip: CreateStripProps = {
    treeReady: tree.data !== undefined,
    canUndo: canUndo,
    canRedo: canRedo,
    historyHold: historyStep ?? (rollbackBusy ? ("rollback" as const) : null),
    onUndo: triggerUndo,
    onRedo: triggerRedo,
    onNewSketch: startSketch,
    canImportStep: bodyFeatureId === null,
    importingStep: importing,
    onImportStep: handleImportStep,
    onNewDatum: openCreateDatum,
    onNewPlaneAlongPath: openCreatePlaneAlongPath,
    canExtrude: hasSolvedSketch,
    onNewExtrude: openCreateExtrude,
    canRevolve: hasSolvedSketch,
    onNewRevolve: openCreateRevolve,
    canSweep: canSweep,
    onNewSweep: openCreateSweep,
    canPipe: hasSolvedSketch || hasSolvedSketch3D || hasBody,
    onNewPipe: openCreatePipe,
    canRib: hasBody && hasOpenSketch,
    onNewRib: openCreateRib,
    onNewSketch3D: openCreateSketch3D,
    canLoft: canLoft,
    onNewLoft: openCreateLoft,
    canModify: hasBody,
    onFillet: openCreateFillet,
    onChamfer: openCreateChamfer,
    onPattern: openCreatePattern,
    scopeSubject: scopeSubject,
    onClearScope: () => setSelectedFeatureId(null),
    onShell: openCreateShell,
    onDraft: openCreateDraft,
    onHole: openCreateHole,
    onMirror: openCreateMirror,
    canBaseFlange: hasSolvedSketch,
    onNewBaseFlange: openCreateBaseFlange,
    canEdgeFlange: isSheetMetal,
    onNewEdgeFlange: openCreateEdgeFlange,
    canHem: isSheetMetal,
    onNewHem: openCreateHem,
    canCornerRelief: canCornerRelief,
    onNewCornerRelief: openCreateCornerRelief,
    canFlatPattern: isSheetMetal,
    flatteningPattern: flatPatternBusy,
    onFlatPattern: openFlatPattern,
    exportingFlatDxf: flatDxfBusy,
    onExportFlatDxf: exportFlatDxf,
    canCombine: bodies.length >= 2,
    onCombine: openCreateCombine,
    parametersOpen: partParameters.panelOpen,
    onToggleParameters: partParameters.togglePanel,
    cutListOpen: cutList.open,
    onToggleCutList: cutList.toggle,
    canMeasure: hasBody,
    measuring: measureActive,
    onToggleMeasure: toggleMeasure,
    sectionActive: sectionView?.active,
    onToggleSection: sectionView?.toggle,
    appearanceOpen: appearances?.open,
    onToggleAppearance: appearances?.toggle,
    onOpenDrawing: partDrawing?.openDrawing,
    drawingBusy: partDrawing?.drawingBusy,
    activeCommand: activeCommand,
    onCommandOk: () => useCommandActionStore.getState().requestSubmit(),
    onCommandCancel: closeEditor,
    onExport: partExport.exporter,
    exportDisabledReason: partExport.gate.blockedReason,
    exportPartial: partExport.gate.partial,
    exportPartialQualifier: partExport.gate.qualifier ?? undefined,
    exportState: partExport.gate.state,
    nextStep: nextStep,
    buildGroup:
      openCreatePlugin !== undefined ? (
        <BuildToolGroup
          catalog={offered}
          treeReady={tree.data !== undefined}
          activeCommand={activeCommand ?? null}
          onOpen={openCreatePlugin}
        />
      ) : null,
  };

  const commands =
    search === undefined || mode !== "off"
      ? null
      : partCommands(strip, { ...search, plugins: offered });
  // For the right-click menu: only the views while a command is open, and
  // nothing while a sketch is drawn.
  useEffect(() => {
    publishCommands(
      commands ??
        (mode === "off" ? commandEntries(PART_COMMANDS, viewActions()) : []),
    );
  });
  useEffect(() => () => publishCommands([]), []);
  const last = useLastCommandStore((state) => state.part);

  return (
    <>
      {mode === "off" ? (
        <>
          <CommandSearchHost
            commands={commands === null ? null : lastFirst(commands, last)}
            footer={(query) => (
              <AddonSearchLine
                query={query}
                plugins={pluginCatalog}
                addons={addons}
                onTurnOn={(id) => setAddon(id, true)}
              />
            )}
          />
          <CreateStrip {...strip} />
        </>
      ) : (
        <>
          <SketchCommandSearch onFinish={finishSketch} />
          <SketchStrip
            onSave={finishSketch}
            saving={syncPending}
            saveError={syncError}
            datumPlanes={datumPlaneOptions}
            onChoosePlaneSpec={(spec) =>
              useSketchStore.getState().choosePlaneSpec(spec)
            }
            onAuthorOffsetPlane={authorOffsetPlane}
            authoringOffset={offsetPlaneBusy}
            offsetPlaneError={offsetPlaneError}
            onTogglePickFace={togglePickFace}
            canPickFace={hasBody}
            facePicking={facePicking}
            authoringFace={facePlaneBusy}
            facePickError={facePlaneError}
            // PICK-2: the prompt is mounted BY `facePicking`, so if the tip
            // stops building while the pick is armed it goes on saying "click
            // a highlighted planar face" at a scene that has none. This is the
            // reason it says instead.
            facePickBlocked={facePicking ? facePickRefusal : null}
          />
        </>
      )}
    </>
  );
}
