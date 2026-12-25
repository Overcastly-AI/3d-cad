/**
 * WHAT THE SKETCHER'S `/` SEARCH RUNS: every tool, every constraint and the
 * sketch's own edits, through the store actions their buttons and keys use.
 */
import type { CommandEntry } from "../shortcuts/commandSearch";
import {
  commandEntries,
  SKETCH_COMMANDS,
  type CommandAction,
  type SketchCommandId,
} from "../shortcuts/commands";
import { useShortcutSheetStore } from "../shortcuts/sheetStore";
import type { ConstraintAction } from "./constraints";
import { useSketchStore } from "./store";
import type { SketchTool } from "./tools";

export interface SketchCommandState {
  hasSelection: boolean;
  canUndo: boolean;
  canRedo: boolean;
  finish: () => void;
}

export function sketchCommands(state: SketchCommandState): CommandEntry[] {
  const store = useSketchStore.getState();
  const actions: Partial<Record<SketchCommandId, CommandAction>> = {
    construction: {
      run: store.toggleConstruction,
      unavailable: state.hasSelection ? null : "select something first",
    },
    "grid-snap": { run: store.toggleSnap },
    "sketch-delete": {
      run: store.deleteSelection,
      unavailable: state.hasSelection ? null : "select something first",
    },
    "finish-sketch": { run: state.finish },
    undo: {
      run: store.undo,
      unavailable: state.canUndo ? null : "nothing to undo",
    },
    redo: {
      run: store.redo,
      unavailable: state.canRedo ? null : "nothing to redo",
    },
    shortcuts: { run: () => useShortcutSheetStore.getState().setOpen(true) },
  };
  for (const id of Object.keys(SKETCH_COMMANDS) as SketchCommandId[]) {
    if (id.startsWith("tool-")) {
      const tool = id.slice("tool-".length) as SketchTool;
      actions[id] = { run: () => store.setTool(tool) };
    } else if (id.startsWith("constrain-")) {
      const action = id.slice("constrain-".length) as ConstraintAction;
      actions[id] = {
        run: () => store.applyConstraint(action),
        // Dimension needs no selection: it then asks for one, as its key does.
        unavailable:
          state.hasSelection || action === "distance"
            ? null
            : "select something first",
      };
    }
  }
  return commandEntries(SKETCH_COMMANDS, actions);
}
