/**
 * SELECT OTHER, as a store — the bridge between the in-canvas pick that knows
 * what a ray through the cursor crosses (`EdgeBandLayer` -> `stackAt`) and the
 * DOM list that lets the modeller choose (`SelectOtherMenu`).
 *
 * SolidWorks opens it with Alt-click (and right-click > Select Other); Fusion
 * with a click-and-hold. Both are wired. The list stays open until a row is
 * taken, Escape, or a press elsewhere: it was asked for, so unlike a hover
 * readout it must not vanish as the pointer travels to it.
 */
import { create } from "zustand";

export interface SelectOtherEntry {
  key: string;
  label: string;
  detail: string;
  ariaLabel: string;
  /** Data attributes the row carries (`data-edge`, `data-face`). */
  data: Record<`data-${string}`, string | number>;
  /** Pre-highlight this entity in the viewport (null = stop). */
  aim: (on: boolean) => void;
  /** Take it. */
  commit: () => void;
}

export interface SelectOtherState {
  open: boolean;
  /** Where it opened, in the viewport container's CSS px. */
  at: { x: number; y: number };
  entries: SelectOtherEntry[];
  depth: number;
  show: (at: { x: number; y: number }, entries: SelectOtherEntry[]) => void;
  setDepth: (depth: number) => void;
  close: () => void;
}

export const useSelectOtherStore = create<SelectOtherState>((set, get) => ({
  open: false,
  at: { x: 0, y: 0 },
  entries: [],
  depth: 0,
  show: (at, entries) => {
    get().entries[get().depth]?.aim(false);
    if (entries.length === 0) {
      set({ open: false, entries: [], depth: 0 });
      return;
    }
    entries[0]?.aim(true);
    set({ open: true, at, entries, depth: 0 });
  },
  setDepth: (depth) => {
    const { entries, depth: was } = get();
    const next = Math.max(0, Math.min(entries.length - 1, depth));
    if (next !== was) entries[was]?.aim(false);
    entries[next]?.aim(true);
    set({ depth: next });
  },
  close: () => {
    const { entries, depth, open } = get();
    if (!open) return;
    entries[depth]?.aim(false);
    set({ open: false, entries: [], depth: 0 });
  },
}));
