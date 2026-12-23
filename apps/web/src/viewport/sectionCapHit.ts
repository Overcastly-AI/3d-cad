/**
 * THE CUT FACE AS A PICK TARGET (SECTION-CAP-OCCLUDE).
 *
 * `SectionCap.tsx` draws the cut face with the stencil buffer, so there is no
 * geometry there for a raycast to meet, and a pick used to pass straight
 * through what looks like solid steel to whatever is behind it. This asks the
 * stencil's own question of one ray: of the surfaces beyond the plane, does it
 * leave more than it enters? If so the ray came through the plane INSIDE
 * material, which is exactly where the cap is drawn.
 *
 * The answer is a hit on the body with no `faceIndex`: solid, and no B-rep
 * face. Every pick handler already treats that as "nothing to address here".
 */
import {
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  Vector3,
  type Intersection,
} from "three";

import { bvhRaycastAll, type HiddenTriangleTest } from "./pickBvh";
import type { KeptRaycaster } from "./sectionView";

/** Is this hit the section's cut face? */
export function isSectionCapHit(hit: Intersection): boolean {
  return (hit as { sectionCap?: boolean }).sectionCap === true;
}

// Scratch. The probe borrows the struck mesh's geometry and placement and
// tests both sides of every triangle, whatever the real mesh's material does.
const probeMesh = new Mesh(
  undefined,
  new MeshBasicMaterial({ side: DoubleSide }),
);
probeMesh.matrixAutoUpdate = false;
const probe = new Raycaster();
const hits: Intersection[] = [];
const normal = new Vector3();

/** A hit this close to a triangle's border may be reported by its neighbour. */
const BORDER = 1e-6;

/**
 * The cut face, if the ray (already narrowed by `clipRayToKept`) enters the
 * kept half through it; null when there is no section, when the camera is on
 * the kept side, or when the ray enters through air.
 */
export function sectionCapHit(
  mesh: Mesh,
  raycaster: Raycaster,
  isUncapped: HiddenTriangleTest,
): Intersection | null {
  // Only a raycaster whose near IS the plane crossing entered there: a stale
  // entry on a reused raycaster never matches its restored near.
  const entry = (raycaster as KeptRaycaster).sectionEntry;
  if (entry === undefined || entry !== raycaster.near) return null;

  probeMesh.geometry = mesh.geometry;
  probeMesh.matrixWorld.copy(mesh.matrixWorld);
  probe.ray.copy(raycaster.ray);
  probe.near = entry;
  probe.far = Infinity;
  hits.length = 0;
  bvhRaycastAll(probeMesh, probe, hits);
  hits.sort((a, b) => a.distance - b.distance);

  let depth = 0;
  // A ray through a shared edge strikes both triangles, one crossing twice.
  let lastEnter = -Infinity;
  let lastLeave = -Infinity;
  for (const hit of hits) {
    if (hit.face == null || isUncapped(hit.faceIndex)) continue;
    normal.copy(hit.face.normal).transformDirection(mesh.matrixWorld);
    const leaves = normal.dot(raycaster.ray.direction) > 0;
    const bary = hit.barycoord;
    if (bary != null && Math.min(bary.x, bary.y, bary.z) < BORDER) {
      const last = leaves ? lastLeave : lastEnter;
      if (leaves) lastLeave = hit.distance;
      else lastEnter = hit.distance;
      if (hit.distance - last <= hit.distance * 1e-7) continue;
    }
    depth += leaves ? 1 : -1;
  }
  hits.length = 0;
  if (depth <= 0) return null;
  const point = raycaster.ray.at(entry, new Vector3());
  return {
    distance: entry,
    point,
    object: mesh,
    sectionCap: true,
  } as Intersection;
}
