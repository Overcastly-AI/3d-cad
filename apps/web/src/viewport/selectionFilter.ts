/**
 * SELECTION FILTERS (benchmark 2026-12, top-15 item 1) — SolidWorks' filter
 * toolbar and Fusion's selection filter: which kinds of entity a click in the
 * viewport may take while a pick is armed.
 *
 * The COMMAND sets the scope it needs: a pick overlay declares the kinds it
 * accepts when it arms (`useSelectionFilterScope`), every accepted kind starts
 * ON, and the bar shows only those (a filter for a kind the command cannot
 * take would be a control that does nothing). The modeller narrows it with
 * the bar or the keys; the next command starts fresh.
 */
import { useEffect } from "react";

import { useGlobalKeys } from "../lib/modalGate";
import { create } from "zustand";

import { KEY_FILTER_EDGES, KEY_FILTER_FACES } from "../shortcuts/registry";

export type PickKind = "faces" | "edges" | "vertices" | "bodies";

/** Display order, SolidWorks' and Fusion's. */
export const PICK_KINDS: readonly PickKind[] = [
  "faces",
  "edges",
  "vertices",
  "bodies",
];

/** The key each kind answers to while a pick is armed, where it has one. */
export const FILTER_KEYS: Partial<Record<PickKind, string>> = {
  faces: KEY_FILTER_FACES,
  edges: KEY_FILTER_EDGES,
};

interface Scope {
  id: number;
  accepts: readonly PickKind[];
  keys: boolean;
}

export interface SelectionFilterState {
  /** The armed command's scope, or null when nothing is being picked. */
  scope: Scope | null;
  on: Record<PickKind, boolean>;
  enter: (scope: Scope) => void;
  leave: (id: number) => void;
  toggle: (kind: PickKind) => void;
}

const ALL_ON: Record<PickKind, boolean> = {
  faces: true,
  edges: true,
  vertices: true,
  bodies: true,
};

export const useSelectionFilterStore = create<SelectionFilterState>(
  (set, get) => ({
    scope: null,
    on: ALL_ON,
    enter: (scope) => set({ scope, on: ALL_ON }),
    leave: (id) => {
      if (get().scope?.id === id) set({ scope: null, on: ALL_ON });
    },
    toggle: (kind) => {
      const { scope, on } = get();
      if (scope === null || !scope.accepts.includes(kind)) return;
      set({ on: { ...on, [kind]: !on[kind] } });
    },
  }),
);

let nextScope = 0;

/**
 * Declare what this armed pick accepts, for as long as it is mounted. `keys`
 * arms X / E: off inside the sketcher, whose letters are its own tools, and in
 * Measure, where the create verbs stay live and E is Extrude.
 */
export function useSelectionFilterScope(
  accepts: readonly PickKind[] | null,
  keys = true,
): void {
  const signature = accepts === null ? null : accepts.join(",");
  useEffect(() => {
    if (signature === null) return;
    nextScope += 1;
    const id = nextScope;
    const kinds = signature === "" ? [] : (signature.split(",") as PickKind[]);
    useSelectionFilterStore.getState().enter({ id, accepts: kinds, keys });
    return () => useSelectionFilterStore.getState().leave(id);
  }, [signature, keys]);
}

/** Is a click allowed to take this kind right now? */
export function useFilterOn(kind: PickKind): boolean {
  return useSelectionFilterStore(
    (s) => s.scope === null || (s.scope.accepts.includes(kind) && s.on[kind]),
  );
}

/** The filter keys, live while a scope with `keys` is armed. */
export function useSelectionFilterKeys(): void {
  useGlobalKeys("selection-filter", (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
      return;
    const { scope, toggle } = useSelectionFilterStore.getState();
    // One kind shows no bar (`SelectionFilterBar`), so no key may change it:
    // a filter switched off unseen would read as a dead pick.
    if (scope === null || !scope.keys || scope.accepts.length < 2) return;
    const key = event.key.toLowerCase();
    const kind = PICK_KINDS.find((k) => FILTER_KEYS[k] === key);
    if (kind === undefined || !scope.accepts.includes(kind)) return;
    event.preventDefault();
    toggle(kind);
  });
}
