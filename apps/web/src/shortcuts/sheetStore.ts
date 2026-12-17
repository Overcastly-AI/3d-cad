import { create } from "zustand";

/**
 * Whether the key card (`ShortcutSheet`) is open. A store rather than the
 * host's own state so the command search can open it: "Keyboard shortcuts"
 * is a command like any other (benchmark 2026-12, item 14).
 */
interface ShortcutSheetState {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
}

export const useShortcutSheetStore = create<ShortcutSheetState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((state) => ({ open: !state.open })),
}));
