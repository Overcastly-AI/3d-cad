/**
 * An assembly's parts in the realistic style. Every occurrence in the same state
 * draws with the same material, and every occurrence of a part with the same
 * mesh, so a thousand bolts cost one of each.
 */
import { assembly as tokens } from "@loft/design/tokens";
import { useMemo } from "react";
import type { BufferGeometry, Material } from "three";

import { useDisplayStyle } from "./displayStyle";
import { type MeshLooks, NO_LOOK } from "./faceLooks";
import { LookMaterial } from "./lookMaterial";
import { lookSurface } from "./lookSurface";

/** What an occurrence shows about itself, strongest first. */
export type InstanceState = "selected" | "clashing" | "unverified" | "rest";

const MARKS: Readonly<Record<InstanceState, readonly [string | null, number]>> =
  {
    selected: [tokens.selectedTint, 0.72],
    clashing: [tokens.clashTint, 0.72],
    unverified: [tokens.unverifiedTint, 0.6],
    rest: [null, 0],
  };

/** A part nothing has said the material of. */
const UNASSIGNED: MeshLooks = {
  kind: "whole",
  body: { id: "", look: NO_LOOK },
};

const shared = new Map<string, LookMaterial>();

/** Made once for the app's life, as the studio matcap is: at most twelve. */
function materialFor(
  state: InstanceState,
  clear: boolean,
  ghost: boolean,
): LookMaterial {
  const key = `${state} ${clear || ghost} ${ghost}`;
  const held = shared.get(key);
  if (held !== undefined) return held;
  const material = new LookMaterial(clear || ghost);
  if (ghost) material.opacity = tokens.ghost.surfaceOpacity;
  material.setMark(...MARKS[state]);
  shared.set(key, material);
  return material;
}

/** The mesh and material of one occurrence, or null in the shaded style. */
export function useInstanceLooks(
  surface: BufferGeometry,
  looks: MeshLooks | null,
  state: InstanceState,
  ghost: boolean,
): { geometry: BufferGeometry; material: Material | Material[] } | null {
  const realistic = useDisplayStyle() === "realistic";
  const drawn = useMemo(
    () => (realistic ? lookSurface(surface, looks ?? UNASSIGNED) : null),
    [realistic, surface, looks],
  );
  return useMemo(() => {
    if (drawn === null) return null;
    const solid = materialFor(state, false, ghost);
    const clear = materialFor(state, true, ghost);
    return {
      geometry: drawn.geometry,
      material:
        drawn.clear === "none"
          ? solid
          : drawn.clear === "all"
            ? clear
            : [solid, clear],
    };
  }, [drawn, state, ghost]);
}
