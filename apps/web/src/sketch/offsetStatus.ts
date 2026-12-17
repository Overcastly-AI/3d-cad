/**
 * The last solve's offset statuses (SKETCH-OFFSET-CHAIN): which offsets
 * followed their chain and which went sick. Kept beside the sketch store, not
 * in it (that store is at its size budget); the persistence hook writes it
 * where it adopts the solve, and the offset layer reads it.
 */
import { create } from "zustand";

import type { SketchOffsetStatus } from "./offsetChain";

interface OffsetStatusState {
  statuses: SketchOffsetStatus[];
  setStatuses: (statuses: readonly SketchOffsetStatus[]) => void;
}

export const useOffsetStatusStore = create<OffsetStatusState>((set) => ({
  statuses: [],
  setStatuses: (statuses) => set({ statuses: [...statuses] }),
}));
