/**
 * WHAT THE ASSEMBLY'S `/` SEARCH RUNS, from the props its band is drawn from
 * plus the component tree's own verbs (ground, hide, isolate, delete).
 */
import type { AssemblyCommandBandProps } from "../components/AssemblyCommandBand";
import { useExportRequestStore } from "../features/exportAction";
import type { CommandEntry } from "../shortcuts/commandSearch";
import {
  ASSEMBLY_COMMANDS,
  commandEntries,
  exportActions,
  viewActions,
  type AssemblyCommandId,
  type CommandAction,
} from "../shortcuts/commands";
import { useShortcutSheetStore } from "../shortcuts/sheetStore";
import { openOutput } from "../features/output";
import type { MateTool } from "./mateStore";

type BandVerb = Extract<
  keyof AssemblyCommandBandProps,
  `on${string}` | "fastener" | "pattern" | "mirror"
>;

/** The command each of the band's verbs is; a new verb needs one to compile. */
export const ASSEMBLY_BAND_COMMANDS: Record<BandVerb, AssemblyCommandId> = {
  onUndo: "undo",
  onRedo: "redo",
  onNewComponent: "new-component",
  onAddPart: "add-part",
  fastener: "fastener",
  onMove: "move",
  onCopy: "copy",
  pattern: "pattern",
  mirror: "mirror",
  onToggleTool: "mate-joint",
  onCheckInterference: "interference",
};

/** The verbs that act on the selected component, and the drawing. */
export interface AssemblySearchExtras {
  /** The selected component's id, or null. */
  selectedId: string | null;
  /** Something is hidden, so "show all" has work to do. */
  anyHidden: boolean;
  /** A write is in flight: the graph's edits wait for it. */
  busy: boolean;
  toggleVisibility: (id: string) => void;
  isolate: (id: string) => void;
  showAll: () => void;
  toggleGrounded: (id: string) => void;
  remove: (id: string) => void;
  /** Why no file can be written now, or null. */
  exportBlocked: string | null;
  drawing: () => void;
  drawingBlocked: string | null;
}

export function assemblyCommands(
  band: AssemblyCommandBandProps,
  extras: AssemblySearchExtras,
): CommandEntry[] {
  const { selectedId } = extras;
  const onSelected = (
    run: (id: string) => void,
    writes = false,
  ): CommandAction => ({
    run: () => selectedId !== null && run(selectedId),
    unavailable:
      selectedId === null
        ? "select a component first"
        : writes && extras.busy
          ? "waiting for the current edit…"
          : null,
  });
  const tool = (
    cell: AssemblyCommandBandProps["pattern"],
  ): CommandAction | undefined =>
    cell === undefined
      ? undefined
      : { run: cell.onToggle, unavailable: cell.blocker };
  const mate = (id: MateTool): CommandAction => ({
    run: () => band.onToggleTool(id),
    unavailable: band.canMate ? null : "add two parts first",
  });
  const history =
    band.historyHold !== null ? "waiting for the current edit…" : null;

  return commandEntries<AssemblyCommandId>(ASSEMBLY_COMMANDS, {
    "new-component": {
      run: band.onNewComponent,
      unavailable: band.newComponentBlocker,
    },
    "add-part": {
      run: band.onAddPart,
      unavailable: band.canAddPart ? null : "loading the assembly",
    },
    fastener: tool(band.fastener),
    move: { run: band.onMove, unavailable: band.moveBlocker },
    copy: { run: band.onCopy, unavailable: band.copyBlocker },
    pattern: tool(band.pattern),
    mirror: tool(band.mirror),
    "mate-joint": mate("joint"),
    "mate-coincident": mate("coincident"),
    "mate-concentric": mate("concentric"),
    "mate-distance": mate("distance"),
    "mate-angle": mate("angle"),
    "mate-lock": mate("lock"),
    interference: {
      run: band.onCheckInterference,
      unavailable: band.canCheckInterference ? null : "add two parts first",
    },
    drawing: { run: extras.drawing, unavailable: extras.drawingBlocked },
    ...exportActions(
      extras.exportBlocked,
      useExportRequestStore.getState().ask,
    ),
    render: { run: () => openOutput("render") },
    ground: onSelected(extras.toggleGrounded, true),
    hide: onSelected(extras.toggleVisibility),
    isolate: onSelected(extras.isolate),
    "show-all": {
      run: extras.showAll,
      unavailable: extras.anyHidden ? null : "nothing is hidden",
    },
    "delete-component": onSelected(extras.remove, true),
    undo: {
      run: band.onUndo,
      unavailable: history ?? (band.canUndo ? null : "nothing to undo"),
    },
    redo: {
      run: band.onRedo,
      unavailable: history ?? (band.canRedo ? null : "nothing to redo"),
    },
    ...viewActions(),
    shortcuts: { run: () => useShortcutSheetStore.getState().setOpen(true) },
  });
}
