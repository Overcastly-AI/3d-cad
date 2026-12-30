/**
 * What the assembly's browser is showing: which rows are open, the search, the
 * filter, and a joint or pattern picked in it. The part's is
 * `partBrowserStore`; this one is scoped to one assembly in the same way.
 */
import { create } from "zustand";

/** The four headings. */
export type AssemblyFold = "components" | "patterns" | "mirrors" | "joints";

/** The kinds the filter button offers. */
export type AssemblyFilter = "all" | "wrong" | "loose" | "grounded" | "hidden";

export const ASSEMBLY_FILTERS: Record<AssemblyFilter, string> = {
  all: "Everything",
  wrong: "Something wrong",
  loose: "Under-constrained",
  grounded: "Grounded",
  hidden: "Hidden",
};

/** Row keys: one name per row, whatever the row is. */
export const foldKey = (fold: AssemblyFold) => `fold:${fold}`;
export const FASTENERS_KEY = "fold:fasteners";
export const copiesKey = (groupKey: string) => `copies:${groupKey}`;
export const componentKey = (instanceId: string) => `component:${instanceId}`;
export const mateKey = (mateId: string) => `mate:${mateId}`;
export const patternKey = (patternId: string) => `pattern:${patternId}`;
export const mirrorKey = (mirrorId: string) => `mirror:${mirrorId}`;

interface AssemblyBrowserState {
  assemblyId: string | null;
  /** Rows the user opened or closed; the rest keep their default. */
  open: ReadonlyMap<string, boolean>;
  query: string;
  filter: AssemblyFilter;
  /** A joint, pattern or mirror picked here, by row key. */
  picked: string | null;
  /** A row to scroll to and focus as soon as it is on screen. */
  focusRequest: string | null;
  setAssembly: (assemblyId: string) => void;
  setOpen: (keys: string | readonly string[], open: boolean) => void;
  setQuery: (query: string) => void;
  setFilter: (filter: AssemblyFilter) => void;
  /** Everything listed again. */
  clearSearch: () => void;
  pick: (key: string | null) => void;
  requestFocus: (key: string | null) => void;
}

const SHOWING_ALL = { query: "", filter: "all" as AssemblyFilter };
const FRESH = {
  open: new Map<string, boolean>(),
  ...SHOWING_ALL,
  picked: null,
  focusRequest: null,
};

export const useAssemblyBrowserStore = create<AssemblyBrowserState>(
  (set, get) => ({
    assemblyId: null,
    ...FRESH,
    setAssembly: (assemblyId) => {
      if (get().assemblyId !== assemblyId) set({ assemblyId, ...FRESH });
    },
    setOpen: (keys, open) => {
      const list = typeof keys === "string" ? [keys] : keys;
      const current = get().open;
      if (list.every((key) => current.get(key) === open)) return;
      set({
        open: new Map([...current, ...list.map((k) => [k, open] as const)]),
      });
    },
    setQuery: (query) => set({ query }),
    setFilter: (filter) => set({ filter }),
    clearSearch: () => set(SHOWING_ALL),
    pick: (picked) => set({ picked }),
    requestFocus: (focusRequest) => set({ focusRequest }),
  }),
);
