/**
 * The insert fastener dialog's viewport pick (zustand): the bridge between the
 * dialog and the in-canvas overlay, as `patternStore` is for patterns. While
 * `active`, a click on a round rim adds that hole; a second click takes it off.
 */
import { create } from "zustand";

import type { EdgeSignature } from "../api/parts";
import { holeKey, type PickedHole } from "./fasteners";

interface FastenerPickState {
  active: boolean;
  holes: readonly PickedHole[];
  /** The placed fastener being changed: its hole is read from the same parts. */
  editing: string | null;
  setEditing: (instanceId: string | null) => void;
  /** Start with no holes, or stop (dropping them). */
  setActive: (active: boolean) => void;
  toggleHole: (
    instanceId: string,
    index: number,
    signature: EdgeSignature,
  ) => void;
}

export const useFastenerPickStore = create<FastenerPickState>((set) => ({
  active: false,
  holes: [],
  editing: null,
  setEditing: (editing) => set({ editing }),
  setActive: (active) => set({ active, holes: [] }),
  toggleHole: (instanceId, index, signature) =>
    set((state) => {
      if (!state.active || signature.curve !== "circle") return state;
      const key = holeKey({ instanceId, index });
      const without = state.holes.filter((hole) => holeKey(hole) !== key);
      return {
        holes:
          without.length < state.holes.length
            ? without
            : [...state.holes, { instanceId, index, signature }],
      };
    }),
}));
