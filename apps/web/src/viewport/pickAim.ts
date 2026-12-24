/**
 * WHEN A PICK MARK GIVES THE POINTER BACK TO THE MODEL (benchmark 2026-12b,
 * gap 1: a click exactly on a Ø30 shoulder edge took the Ø25 root, because the
 * root's 24 px mark lay over it).
 *
 * A mark is a DOM button over the canvas, so the browser hands it every click
 * in its disc, whatever is drawn there. Fusion 360 and SolidWorks answer with
 * the nearest visible thing the command accepts. So while the pointer is on a
 * mark, the mark layer asks what the running command would take from the MODEL
 * at that pixel (the armed `PickSurface`s and `EdgeBandLayer`s register here),
 * and the mark yields when that is the better answer. The click then goes to
 * the canvas, where the command's own hit-test picks and pre-highlights it.
 *
 * Nothing usable under the pointer means the mark keeps its whole disc: it is
 * then the only way to say that pick, and a 24 px target is a kind one.
 */
import type { RootStore } from "@react-three/fiber";
import { Raycaster, Vector2 } from "three";
import type { Camera, Intersection, Mesh, Plane, Vector3 } from "three";

import { pointVisible } from "./edgeBandProbe";
import { castKept } from "./sectionView";

/** What the command would take from the model at the pointer. */
export type PickAim =
  | { kind: "face" }
  /** An edge, and how far from the pointer it runs on screen. */
  | { kind: "edge"; px: number };

/** The drawn half of a mark: the glyph and its ring, not the 24 px target. */
export const GLYPH_RADIUS_PX = 8;

/** An edge nearer than this to the pointer is what the click landed on. */
const ON_EDGE_PX = 3;

export interface MarkUnderPointer {
  /** A point (vertex, centre), which edges run through, as in a snap. */
  point: boolean;
  /** The mark's anchor is behind the model. */
  covered: boolean;
  /** Pointer to the mark's centre, in CSS px. */
  px: number;
}

/** Whether the mark lets the click through to `aim`. */
export function markYields(mark: MarkUnderPointer, aim: PickAim | null) {
  if (aim === null) return false;
  if (mark.covered) return true;
  // On the glyph of a point, the point is what is under the pointer; its own
  // edges always run through it.
  if (mark.point || aim.kind === "face") return mark.px > GLYPH_RADIUS_PX;
  return mark.px > aim.px + ON_EDGE_PX;
}

/** A pickable surface of the running command, and an occluder for its marks. */
export interface AimSurface {
  mesh: () => Mesh | null;
  /** Whether a click on this triangle picks something. */
  accepts: (triangle: number | null | undefined) => boolean;
}

/** The screen gap to the edge a click at this NDC point would take, or null. */
export type AimBand = (ndcX: number, ndcY: number) => number | null;

export interface PickAims {
  readonly surfaces: Set<AimSurface>;
  readonly bands: Set<AimBand>;
}

const byStore = new WeakMap<RootStore, PickAims>();

export function pickAimsOf(store: RootStore): PickAims {
  let aims = byStore.get(store);
  if (aims === undefined) {
    aims = { surfaces: new Set(), bands: new Set() };
    byStore.set(store, aims);
  }
  return aims;
}

const raycaster = new Raycaster();
const ndc = new Vector2();
const hits: Intersection[] = [];

/** The best visible pick at an NDC point: an edge in reach, else the face. */
export function aimAt(
  aims: PickAims,
  ndcX: number,
  ndcY: number,
  camera: Camera,
  clip: Plane | null,
): PickAim | null {
  let px: number | null = null;
  for (const band of aims.bands) {
    const gap = band(ndcX, ndcY);
    if (gap !== null && (px === null || gap < px)) px = gap;
  }
  if (px !== null) return { kind: "edge", px };

  ndc.set(ndcX, ndcY);
  raycaster.setFromCamera(ndc, camera);
  let nearest = Infinity;
  let accepted = false;
  for (const surface of aims.surfaces) {
    const mesh = surface.mesh();
    if (mesh === null) continue;
    hits.length = 0;
    castKept(raycaster, clip, () =>
      raycaster.intersectObject(mesh, false, hits),
    );
    for (const hit of hits) {
      if (hit.distance >= nearest) continue;
      nearest = hit.distance;
      accepted = surface.accepts(hit.faceIndex);
    }
  }
  return accepted ? { kind: "face" } : null;
}

/** Whether any of the command's bodies hides a world point from the camera. */
export function isCovered(
  aims: PickAims,
  point: Vector3,
  camera: Camera,
  height: number,
  clip: Plane | null,
): boolean {
  for (const surface of aims.surfaces) {
    const mesh = surface.mesh();
    if (mesh !== null && !pointVisible(point, camera, height, mesh, clip))
      return true;
  }
  return false;
}
