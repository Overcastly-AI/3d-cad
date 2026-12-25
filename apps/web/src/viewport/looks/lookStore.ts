/**
 * The open part's looks as its viewport reads them (the part page writes them,
 * as it writes the tints: `bodyTints.ts`). `bodies` serves a mesh that can be
 * split into its bodies here; `placed` is geometry's own answer for one mesh and
 * stands in for it there.
 */
import { create } from "zustand";

import type { BodyLook, MeshLooks } from "./faceLooks";

interface PartLookState {
  bodies: readonly BodyLook[];
  /** `glb` is the mesh's bytes, as the page fetched them: they identify it. */
  placed: { glb: ArrayBuffer; looks: MeshLooks } | null;
}

export const NO_PART_LOOKS: PartLookState = { bodies: [], placed: null };

export const usePartLookStore = create<PartLookState>(() => NO_PART_LOOKS);
