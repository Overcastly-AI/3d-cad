/**
 * The part's body tints (APPEARANCE) as the scene reads them: the part page
 * writes each coloured body's matcap multiply, keyed by its part-view body key
 * (`body:<id>`), and `ModelMesh` paints them. A store for the reason
 * `partView.ts` gives: authored in the DOM, drawn in WebGL, on opposite
 * branches of the workspace tree.
 */
import { create } from "zustand";

const NONE: ReadonlyMap<string, string> = new Map();

interface BodyTintState {
  tints: ReadonlyMap<string, string>;
  setTints: (tints: ReadonlyMap<string, string>) => void;
}

function sameTints(
  a: ReadonlyMap<string, string>,
  b: ReadonlyMap<string, string>,
): boolean {
  if (a.size !== b.size) return false;
  for (const [key, value] of a) if (b.get(key) !== value) return false;
  return true;
}

export const useBodyTintStore = create<BodyTintState>((set, get) => ({
  tints: NONE,
  setTints: (tints) => {
    if (sameTints(get().tints, tints)) return;
    set({ tints: tints.size === 0 ? NONE : tints });
  },
}));
