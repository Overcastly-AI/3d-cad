/**
 * The part's tints (APPEARANCE) as the scene reads them: the part page
 * writes each coloured body's matcap multiply, keyed by its part-view body key
 * (`body:<id>`), and `ModelMesh` paints them. Once geometry has placed the
 * colours on the faces (a part with coloured faces, or with several bodies)
 * `faces` holds one tint per coloured face and stands in for `tints` on the
 * mesh it was made for, and on no other. A store for the reason
 * `partView.ts` gives: authored in the DOM, drawn in WebGL, on opposite
 * branches of the workspace tree.
 */
import { create } from "zustand";

const NONE: ReadonlyMap<string, string> = new Map();

/** Every coloured face's tint by B-rep ordinal, for one mesh. */
export interface MeshFaceTints {
  /** The mesh's bytes, as the page fetched them: they identify the mesh. */
  glb: ArrayBuffer;
  tints: ReadonlyMap<number, string>;
}

interface BodyTintState {
  tints: ReadonlyMap<string, string>;
  setTints: (tints: ReadonlyMap<string, string>) => void;
  faces: MeshFaceTints | null;
  setFaces: (faces: MeshFaceTints | null) => void;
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
  faces: null,
  setFaces: (faces) => {
    if (get().faces !== faces) set({ faces });
  },
}));
