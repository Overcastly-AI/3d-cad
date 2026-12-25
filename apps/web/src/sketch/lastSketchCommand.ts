/** Records the sketcher's last command for Repeat (`shortcuts/lastCommand`). */
import type { SketchCommandId } from "../shortcuts/commands";
import { useLastCommandStore } from "../shortcuts/lastCommand";
import type { SketchSet } from "./history";
import type { SketchState } from "./store";

type Creator = (set: SketchSet, get: () => SketchState) => SketchState;

const note = (id: SketchCommandId) =>
  useLastCommandStore.getState().note("sketch", id);

/**
 * Wraps the store so every way in is heard: the toolbar, a key, the search and
 * a menu all end in these two actions. Select is putting a tool down, not a
 * command.
 */
export const withLastCommand =
  (creator: Creator): Creator =>
  (set, get) => {
    const state = creator(set, get);
    return {
      ...state,
      setTool: (tool) => {
        if (tool !== "select") note(`tool-${tool}`);
        state.setTool(tool);
      },
      applyConstraint: (action) => {
        note(`constrain-${action}`);
        state.applyConstraint(action);
      },
    };
  };
