/** Whether the command search can open here, and whether it is open. */
import { create } from "zustand";

export const useCommandSearch = create<{
  /** `held` while a command is open; null on a page that has no search. */
  offered: "ready" | "held" | null;
  open: boolean;
}>(() => ({ offered: null, open: false }));

export const openCommandSearch = (): void =>
  useCommandSearch.setState(({ offered }) => ({ open: offered === "ready" }));

export const closeCommandSearch = (): void =>
  useCommandSearch.setState({ open: false });
