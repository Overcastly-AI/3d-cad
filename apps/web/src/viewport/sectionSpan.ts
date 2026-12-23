/**
 * How far the DRAWN bodies reach along a section plane's normal: what the
 * section opens through the middle of, and what its slider sweeps, once a body
 * has been switched off and the kernel's whole-part box no longer describes
 * what is on screen.
 */
import type { BufferGeometry } from "three";

import { faceOrdinalOfTriangle } from "./glbGeometry";
import type { ScenePlane } from "./sectionView";

/**
 * The signed distances from `base` of the nearest and farthest drawn vertex,
 * or null when every face is in `undrawn`.
 */
export function visibleSpan(
  geometry: BufferGeometry,
  undrawn: ReadonlySet<number>,
  base: ScenePlane,
): readonly [number, number] | null {
  const position = geometry.getAttribute("position");
  if (position === undefined) return null;
  const index = geometry.index;
  const [px, py, pz] = base.point;
  const [nx, ny, nz] = base.normal;
  const corners = index?.count ?? position.count;
  let lo = Infinity;
  let hi = -Infinity;
  for (let corner = 0; corner < corners; corner += 3) {
    const ordinal = faceOrdinalOfTriangle(geometry, corner / 3);
    if (ordinal !== null && undrawn.has(ordinal)) continue;
    for (let k = corner; k < corner + 3; k += 1) {
      const v = index === null ? k : index.getX(k);
      const d =
        (position.getX(v) - px) * nx +
        (position.getY(v) - py) * ny +
        (position.getZ(v) - pz) * nz;
      if (d < lo) lo = d;
      if (d > hi) hi = d;
    }
  }
  return lo <= hi ? [lo, hi] : null;
}
