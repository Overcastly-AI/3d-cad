/**
 * THE LAST COMMAND, so it can be started again: the first row of a right-click
 * menu ("Repeat Hole"), and the first row of the `/` search for anyone without
 * a mouse. One per workspace, because a sketch's Line is not a part command.
 */
import { create } from "zustand";

import type { CommandEntry } from "./commandSearch";

export type CommandWorkspace = "part" | "sketch" | "assembly" | "drawing";

interface LastCommandState {
  part: string | null;
  sketch: string | null;
  assembly: string | null;
  drawing: string | null;
  note: (workspace: CommandWorkspace, id: string) => void;
}

export const useLastCommandStore = create<LastCommandState>((set) => ({
  part: null,
  sketch: null,
  assembly: null,
  drawing: null,
  note: (workspace, id) => set({ [workspace]: id }),
}));

/** `commands` with the last one first; the search keeps ties in this order. */
export function lastFirst(
  commands: readonly CommandEntry[],
  last: string | null,
): readonly CommandEntry[] {
  const found = commands.find((entry) => entry.id === last);
  if (found === undefined) return commands;
  return [found, ...commands.filter((entry) => entry !== found)];
}
