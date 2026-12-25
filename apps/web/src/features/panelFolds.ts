/**
 * Which folds of the right panel are open, in this browser. Someone who watches
 * the volume while they model opens it once, and it stays open.
 */
import { create } from "zustand";

export const PANEL_FOLDS_KEY = "loft.right-panel.v1";

/** `whole`: the whole part or assembly under a selection. `details`: the center
 * of mass, the corners and the counts. */
export type PanelFold = "whole" | "details";

export function readPanelFolds(): Record<PanelFold, boolean> {
  try {
    const raw = JSON.parse(
      globalThis.localStorage.getItem(PANEL_FOLDS_KEY) ?? "{}",
    ) as Partial<Record<PanelFold, unknown>> | null;
    return { whole: raw?.whole === true, details: raw?.details === true };
  } catch {
    return { whole: false, details: false };
  }
}

export const usePanelFolds = create<{
  open: Record<PanelFold, boolean>;
  setOpen: (fold: PanelFold, open: boolean) => void;
}>((set, get) => ({
  open: readPanelFolds(),
  setOpen: (fold, value) => {
    const open = { ...get().open, [fold]: value };
    set({ open });
    try {
      globalThis.localStorage.setItem(PANEL_FOLDS_KEY, JSON.stringify(open));
    } catch {
      // Full or private storage: it still holds until the page is reloaded.
    }
  },
}));
