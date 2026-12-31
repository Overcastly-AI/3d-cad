/**
 * WHAT THE PART WORKSPACE'S `/` SEARCH RUNS. The rows come from the registry
 * (`shortcuts/commands.ts`); the verbs and their gates come from the SAME props
 * the command band is drawn from, so the search cannot offer a verb the band
 * refuses, or miss one it has: `BAND_COMMANDS` names a command for every verb
 * the band takes, and a new one without a name does not compile.
 */
import type { FeatureResponse } from "../../api/parts";
import type { PluginManifest } from "../../api/plugins";
import type { CreateStripProps } from "../../components/CreateStrip";
import { buildTools } from "../../features/customFeature";
import { useExportRequestStore } from "../../features/exportAction";
import { pickStepFile } from "../../lib/pickFile";
import type { CommandEntry } from "../../shortcuts/commandSearch";
import {
  commandEntries,
  exportActions,
  PART_COMMANDS,
  viewActions,
  type CommandAction,
  type PartCommandId,
} from "../../shortcuts/commands";
import { openOutput } from "../../features/output";
import { useShortcutSheetStore } from "../../shortcuts/sheetStore";

type BandVerb = Exclude<
  Extract<keyof CreateStripProps, `on${string}`>,
  // The open command's own buttons, and the scope chip's clear.
  "onCommandOk" | "onCommandCancel" | "onClearScope"
>;

/** The command each of the band's verbs is. */
export const BAND_COMMANDS: Record<BandVerb, PartCommandId> = {
  onUndo: "undo",
  onRedo: "redo",
  onNewSketch: "sketch",
  onImportStep: "import-step",
  onNewDatum: "plane",
  onNewPlaneAlongPath: "plane-along-path",
  onNewExtrude: "extrude",
  onNewRevolve: "revolve",
  onNewSweep: "sweep",
  onNewPipe: "pipe",
  onNewRib: "rib",
  onNewSketch3D: "sketch-3d",
  onNewLoft: "loft",
  onFillet: "fillet",
  onChamfer: "chamfer",
  onPattern: "pattern",
  onShell: "shell",
  onDraft: "draft",
  onHole: "hole",
  onMirror: "mirror",
  onNewBaseFlange: "base-flange",
  onNewEdgeFlange: "edge-flange",
  onNewHem: "hem",
  onNewCornerRelief: "corner-relief",
  onFlatPattern: "flat-pattern",
  onExportFlatDxf: "flat-dxf",
  onCombine: "combine",
  onToggleParameters: "parameters",
  onToggleCutList: "cut-list",
  onOpenDrawing: "drawing",
  onToggleMeasure: "measure",
  onToggleSection: "section",
  onToggleAppearance: "appearance",
};

/** The verbs that live outside the band: the tree's, and the File menu's. */
export interface PartSearchExtras {
  /** The feature selected in the tree or the timeline, or null. */
  selected: FeatureResponse | null;
  editFeature: (feature: FeatureResponse) => void;
  renameFeature: (feature: FeatureResponse) => void;
  suppressFeature: (feature: FeatureResponse) => void;
  deleteFeature: (feature: FeatureResponse) => void;
  saveVersion: () => void;
  openVersions: () => void;
  /** Why no file can be written now, or null (the header's Export says it too). */
  exportBlocked: string | null;
  plugins?: readonly PluginManifest[] | undefined;
  openPlugin?: ((manifest: PluginManifest) => void) | undefined;
}

export function partCommands(
  strip: CreateStripProps,
  extras: PartSearchExtras,
): CommandEntry[] {
  const act = (
    run: (() => void) | undefined,
    ready = true,
    needs = "",
  ): CommandAction | undefined =>
    run === undefined
      ? undefined
      : {
          run,
          unavailable: !strip.treeReady
            ? "loading the part"
            : ready
              ? null
              : needs,
        };
  const body = strip.canModify === true;
  const onFeature = (run: (feature: FeatureResponse) => void) => {
    const { selected } = extras;
    return act(
      () => selected !== null && run(selected),
      selected !== null,
      "select a feature first",
    );
  };
  const { onImportStep } = strip;
  const step = strip.historyHold ?? null;

  const actions: Partial<Record<PartCommandId, CommandAction | undefined>> = {
    sketch: act(strip.onNewSketch),
    "sketch-3d": act(strip.onNewSketch3D),
    plane: act(strip.onNewDatum),
    "plane-along-path": act(
      strip.onNewPlaneAlongPath,
      strip.canPipe,
      "needs a sketch curve or an edge",
    ),
    extrude: act(strip.onNewExtrude, strip.canExtrude, "needs a solved sketch"),
    revolve: act(strip.onNewRevolve, strip.canRevolve, "needs a solved sketch"),
    sweep: act(strip.onNewSweep, strip.canSweep, "needs a profile and a path"),
    pipe: act(strip.onNewPipe, strip.canPipe, "needs a path sketch"),
    loft: act(strip.onNewLoft, strip.canLoft, "needs two profiles"),
    rib: act(strip.onNewRib, strip.canRib, "needs a body and an open sketch"),
    hole: act(strip.onHole, body, "needs a body"),
    fillet: act(strip.onFillet, body, "needs a body"),
    chamfer: act(strip.onChamfer, body, "needs a body"),
    shell: act(strip.onShell, body, "needs a body"),
    draft: act(strip.onDraft, body, "needs a body"),
    pattern: act(strip.onPattern, body, "needs a body"),
    mirror: act(strip.onMirror, body, "needs a body"),
    combine: act(strip.onCombine, strip.canCombine, "needs two bodies"),
    parameters: act(strip.onToggleParameters),
    "base-flange": act(
      strip.onNewBaseFlange,
      strip.canBaseFlange,
      "needs a solved sketch",
    ),
    "edge-flange": act(
      strip.onNewEdgeFlange,
      strip.canEdgeFlange,
      "needs a base flange",
    ),
    hem: act(strip.onNewHem, strip.canHem, "needs a base flange"),
    "corner-relief": act(
      strip.onNewCornerRelief,
      strip.canCornerRelief,
      "needs two edge flanges that meet",
    ),
    "flat-pattern": act(
      strip.onFlatPattern,
      strip.canFlatPattern === true && strip.flatteningPattern !== true,
      strip.flatteningPattern === true ? "working…" : "needs a base flange",
    ),
    "flat-dxf": act(
      strip.onExportFlatDxf,
      strip.canFlatPattern === true && strip.exportingFlatDxf !== true,
      strip.exportingFlatDxf === true ? "writing…" : "needs a base flange",
    ),
    measure: act(strip.onToggleMeasure, strip.canMeasure, "needs a body"),
    section: act(strip.onToggleSection, strip.canMeasure, "needs a body"),
    appearance: act(strip.onToggleAppearance, strip.canMeasure, "needs a body"),
    "cut-list": act(strip.onToggleCutList),
    drawing: act(
      strip.onOpenDrawing,
      strip.drawingBusy !== true,
      "creating the sheet…",
    ),
    "import-step": act(
      onImportStep === undefined ? undefined : () => pickStepFile(onImportStep),
      strip.canImportStep === true && strip.importingStep !== true,
      strip.importingStep === true
        ? "importing…"
        : "the part already has a body",
    ),
    ...exportActions(
      extras.exportBlocked,
      useExportRequestStore.getState().ask,
    ),
    render: { run: () => openOutput("render") },
    "edit-feature": onFeature(extras.editFeature),
    "rename-feature": onFeature(extras.renameFeature),
    "suppress-feature": onFeature(extras.suppressFeature),
    "delete-feature": onFeature(extras.deleteFeature),
    undo: act(
      strip.onUndo,
      strip.canUndo === true && step === null,
      "nothing to undo",
    ),
    redo: act(
      strip.onRedo,
      strip.canRedo === true && step === null,
      "nothing to redo",
    ),
    "save-version": { run: extras.saveVersion },
    versions: { run: extras.openVersions },
    ...viewActions(),
    shortcuts: { run: () => useShortcutSheetStore.getState().setOpen(true) },
  };
  return [
    ...commandEntries(PART_COMMANDS, actions),
    ...pluginCommands(strip.treeReady, extras),
  ];
}

/** The installed plugins, by the title and the words of their own manifest. */
function pluginCommands(
  treeReady: boolean,
  { plugins, openPlugin }: PartSearchExtras,
): CommandEntry[] {
  if (openPlugin === undefined) return [];
  return buildTools(plugins).map((manifest) => ({
    id: `plugin-${manifest.id}`,
    label: manifest.title,
    group: "Build",
    keywords: [manifest.description, "plugin", "custom feature"],
    unavailable: treeReady ? null : "loading the part",
    run: () => openPlugin(manifest),
  }));
}
