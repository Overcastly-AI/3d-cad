/**
 * What the part browser is showing: which rows are open, the search, the
 * filter. A store, not component state, because the panel unmounts its body
 * when it is collapsed, and because the row menu, the pinned failure and the
 * tree all act on it. Scoped to one part: opening another starts afresh.
 */
import { create } from "zustand";

import type { BrowserFilter } from "./partBrowser";

export type BrowserGroup = "origin" | "bodies" | "features";

/** Row keys: one name per row, whatever the row is. */
export const groupKey = (group: BrowserGroup) => `group:${group}`;
export const featureKey = (featureId: string) => `feature:${featureId}`;
export const memberKey = (memberId: string) => `member:${memberId}`;

interface PartBrowserState {
  partId: string | null;
  /** Rows the user opened or closed; the rest keep their default. */
  open: ReadonlyMap<string, boolean>;
  query: string;
  filter: BrowserFilter;
  /** "Show what uses it": only this feature and the ones that use it. */
  usersOf: string | null;
  /** A body picked in the browser, and the feature that made it. */
  pickedBody: { readonly key: string; readonly featureId: string } | null;
  /** A row to scroll to and focus as soon as it is on screen. */
  focusRequest: string | null;
  setPart: (partId: string) => void;
  setOpen: (key: string, open: boolean) => void;
  setManyOpen: (keys: readonly string[], open: boolean) => void;
  setQuery: (query: string) => void;
  setFilter: (filter: BrowserFilter) => void;
  showUsersOf: (featureId: string) => void;
  /** Everything listed again. */
  clearSearch: () => void;
  pickBody: (picked: { key: string; featureId: string } | null) => void;
  requestFocus: (key: string | null) => void;
}

const SHOWING_ALL = {
  query: "",
  filter: "all" as BrowserFilter,
  usersOf: null,
};

export const usePartBrowserStore = create<PartBrowserState>((set, get) => ({
  partId: null,
  open: new Map(),
  ...SHOWING_ALL,
  pickedBody: null,
  focusRequest: null,
  setPart: (partId) => {
    if (get().partId === partId) return;
    set({
      partId,
      open: new Map(),
      ...SHOWING_ALL,
      pickedBody: null,
      focusRequest: null,
    });
  },
  setOpen: (key, open) => get().setManyOpen([key], open),
  setManyOpen: (keys, open) => {
    const current = get().open;
    if (keys.every((key) => current.get(key) === open)) return;
    const next = new Map(current);
    for (const key of keys) next.set(key, open);
    set({ open: next });
  },
  setQuery: (query) => set({ query }),
  setFilter: (filter) => set({ filter, usersOf: null }),
  showUsersOf: (usersOf) => set({ ...SHOWING_ALL, usersOf }),
  clearSearch: () => set(SHOWING_ALL),
  pickBody: (pickedBody) => set({ pickedBody }),
  requestFocus: (focusRequest) => set({ focusRequest }),
}));
