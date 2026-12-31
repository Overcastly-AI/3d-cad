/**
 * What the assembly's browser is showing: which rows are open, the search, the
 * filter, and a joint or pattern picked in it. The part's is
 * `partBrowserStore`; this one is scoped to one assembly in the same way.
 */
import { create } from "zustand";

/** The headings. Joints name the motion they leave; Mates are the single
 * relations (Concentric, Distance), which name what they hold. */
export type AssemblyFold =
  "components" | "patterns" | "mirrors" | "joints" | "mates";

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
/** A component inside a sub-assembly, by the instance ids down to it. */
export const innerKey = (path: readonly string[]) => `inner:${path.join("/")}`;
export const innerPath = (key: string | null): readonly string[] | null =>
  key?.startsWith("inner:") === true
    ? (key.slice("inner:".length).split("|")[0] ?? "").split("/")
    : null;
/** A row for several of the components at *path*, by what they share. */
export const innerSetKey = (path: readonly string[], what: string) =>
  `${innerKey(path)}|${what}`;

/** What was asked of a component inside a sub-assembly that only its own
 * assembly can do. */
export type AskedInside = "remove" | "rename";

interface AssemblyBrowserState {
  assemblyId: string | null;
  /** Rows the user opened or closed; the rest keep their default. */
  open: ReadonlyMap<string, boolean>;
  query: string;
  filter: AssemblyFilter;
  /** A joint, a pattern, a mirror or all of a part's copies picked here, by row
   * key, and the components the 3D view lights for it. */
  picked: string | null;
  pickedIds: readonly string[];
  /** The component whose name is being typed, as it was named when that began. */
  renaming: { id: string; was: string } | null;
  /** A row to scroll to and focus as soon as it is on screen. */
  focusRequest: string | null;
  /** Something was asked of the picked row that is done in another document:
   * the page says where, until something else is picked. */
  elsewhere: AskedInside | null;
  setAssembly: (assemblyId: string) => void;
  setOpen: (keys: string | readonly string[], open: boolean) => void;
  setQuery: (query: string) => void;
  setFilter: (filter: AssemblyFilter) => void;
  /** Everything listed again. */
  clearSearch: () => void;
  pick: (key: string | null, instanceIds?: readonly string[]) => void;
  rename: (component: { id: string; was: string } | null) => void;
  requestFocus: (key: string | null) => void;
  askElsewhere: (asked: AskedInside | null) => void;
}

const SHOWING_ALL = { query: "", filter: "all" as AssemblyFilter };
const NOTHING: readonly string[] = [];
const FRESH = {
  open: new Map<string, boolean>(),
  ...SHOWING_ALL,
  picked: null,
  pickedIds: NOTHING,
  renaming: null,
  focusRequest: null,
  elsewhere: null,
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
    pick: (picked, pickedIds = NOTHING) => {
      if (picked === null && get().picked === null) return;
      set({ picked, pickedIds, elsewhere: null });
    },
    rename: (renaming) => set({ renaming }),
    requestFocus: (focusRequest) => set({ focusRequest }),
    askElsewhere: (elsewhere) => set({ elsewhere }),
  }),
);

/** The copies selected together ("Select all"), or none. */
export const pickedCopies = (
  state: Pick<AssemblyBrowserState, "picked" | "pickedIds">,
): readonly string[] =>
  state.picked?.startsWith("copies:") === true || state.picked === FASTENERS_KEY
    ? state.pickedIds
    : NOTHING;
