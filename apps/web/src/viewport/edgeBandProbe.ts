/**
 * THE EDGE BAND'S HIT-TEST AT ONE SCREEN POINT — the raycasts around
 * `resolveBandIntersections`, lifted out of `EdgeBandLayer` so the exact code
 * the pointer and the mark seats run can be unit-tested against real three.js
 * objects (a `LineSegments2` band and a surface mesh) without a canvas.
 *
 * Two raycasts live here, and the second is the review fix to
 * EDGE-MARK-OVERLAP:
 *
 *  1. the CURSOR ray: every band segment inside the 24 px corridor, each with
 *     its `screenGapPx`, plus the surface hits for the occlusion test;
 *  2. the OWN-PIXEL ray, asked only for a band hit that is nearer the cursor
 *     than the depth-nearest one: cast through the hit's own projected point,
 *     it proves the edge is in front of every drawn surface THERE. The body-
 *     scale occlusion bias cannot prove that on a wall thinner than the bias
 *     (see `resolveBandIntersections`), and without the proof an edge hidden
 *     behind a 2 mm wall beat the visible rim beside it.
 */
import { Raycaster, Vector2, Vector3 } from "three";
import type { Camera, Intersection, Object3D, Plane } from "three";

import { resolveBandIntersections, type BandIntersection } from "./edgeBand";
import { isSectionCapHit } from "./sectionCapHit";
import { castKept, isRemoved } from "./sectionView";

/**
 * How far in front of an edge a surface may be, at the edge's own pixel, and
 * the edge still count as visible — in SCREEN pixels, converted to depth at
 * the edge's distance. An edge lies ON the faces it bounds, so a ray through
 * its own pixel meets the surface at the edge itself, give or take float error
 * and the chord sag between the edge's polyline and the face tessellation.
 * Three pixels is ~0.3 mm at the enclosure's framing: ample for that, and an
 * order of magnitude inside a 2 mm wall.
 */
export const EDGE_VISIBLE_TOLERANCE_PX = 3;

/** A band hit as three-stdlib's `LineSegments2.raycast` reports it. */
type BandProbeHit = Intersection & {
  /** The segment's point nearest the ray, in world space. */
  pointOnLine?: Vector3;
  screenGapPx?: number;
};

/** World size of one screen pixel at `distance` from the camera. */
function worldPerPixel(camera: Camera, distance: number, height: number) {
  const c = camera as unknown as {
    isPerspectiveCamera?: boolean;
    isOrthographicCamera?: boolean;
    fov?: number;
    top?: number;
    bottom?: number;
    zoom?: number;
  };
  if (c.isOrthographicCamera === true) {
    return ((c.top ?? 1) - (c.bottom ?? -1)) / (c.zoom ?? 1) / height;
  }
  const fov = ((c.fov ?? 50) * Math.PI) / 180;
  return (2 * distance * Math.tan(fov / 2)) / height;
}

/** Scratch held across calls: the probe runs per pointer move and per seat. */
const cursorRaycaster = new Raycaster();
const ownRaycaster = new Raycaster();
const ndc = new Vector2();
const ownNdc = new Vector2();
const projected = new Vector3();
const cursorHits: Intersection[] = [];
const ownHits: Intersection[] = [];

/** Everything one band hit-test needs. */
export interface BandProbeTargets {
  camera: Camera;
  /** Canvas size in CSS px. */
  width: number;
  height: number;
  /** The `LineSegments2` carrying the corridors. */
  band: Object3D;
  /** The drawn surface for occlusion, or null when there is none. */
  surface: Object3D | null;
  edgeOfSegment: Uint32Array;
  bias: number;
  /**
   * The active section's clip plane (`clipPlaneOf`), or null/absent without
   * one. The band is a `LineSegments2`, whose raycast ignores the raycaster's
   * near/far, so the section's narrowed pick ray (`clipRayToKept`) cannot stop
   * it; and these rays are cast here, not by r3f. So the probe drops every hit
   * whose point the section removed: a band segment there is an edge the user
   * cannot see, and a surface there is not drawn and occludes nothing. As in
   * Fusion and SolidWorks, what the section cut away cannot be picked.
   */
  clip?: Plane | null;
}

/** Drop, in place, every BAND hit on the section's removed side. */
function keepSectioned(hits: Intersection[], clip: Plane | null | undefined) {
  if (clip === null || clip === undefined) return;
  let kept = 0;
  for (const hit of hits) {
    // A surface hit was cast over the kept half already (`castKept`), and the
    // cap's own hit lies ON the plane, where rounding could call it removed.
    const point = (hit as BandProbeHit).pointOnLine;
    if (point === undefined || !isRemoved(clip, point)) hits[kept++] = hit;
  }
  hits.length = kept;
}

/**
 * Is this band hit in front of every drawn surface at its OWN pixel?
 */
export function visibleAtOwnPixel(
  hit: BandIntersection,
  targets: BandProbeTargets,
): boolean {
  const point = (hit as unknown as BandProbeHit).pointOnLine;
  if (point === undefined) return false;
  return pointVisible(
    point,
    targets.camera,
    targets.height,
    targets.surface,
    targets.clip,
  );
}

/** What {@link resolveBandAt} answered, with how near the pointer runs to it. */
export interface BandAnswer {
  index: number;
  /** Screen distance from the pointer to the edge, in CSS px. */
  px: number;
}

/** {@link resolveBandAt}, with the screen distance (`pickAim.ts`). */
export function bandAnswerAt(
  ndcX: number,
  ndcY: number,
  targets: BandProbeTargets,
): BandAnswer | null {
  const index = resolveBandAt(ndcX, ndcY, targets);
  if (index === null) return null;
  let px = Infinity;
  for (const hit of cursorHits as BandProbeHit[]) {
    if (hit.object !== targets.band || typeof hit.faceIndex !== "number")
      continue;
    if (targets.edgeOfSegment[hit.faceIndex] !== index) continue;
    px = Math.min(px, hit.screenGapPx ?? Infinity);
  }
  return { index, px };
}

/**
 * Which edge a pointer at this NDC point addresses, or null.
 */
export function resolveBandAt(
  ndcX: number,
  ndcY: number,
  targets: BandProbeTargets,
): number | null {
  const { camera, band, surface } = targets;
  ndc.set(ndcX, ndcY);
  cursorRaycaster.setFromCamera(ndc, camera);
  cursorHits.length = 0;
  cursorRaycaster.intersectObject(band, false, cursorHits);
  const halfW = targets.width / 2;
  const halfH = targets.height / 2;
  // Measured before the surface hits join the list, so every entry here is a
  // band hit carrying three-stdlib's `pointOnLine`.
  for (const hit of cursorHits as BandProbeHit[]) {
    if (hit.pointOnLine === undefined) continue;
    projected.copy(hit.pointOnLine).project(camera);
    hit.screenGapPx = Math.hypot(
      (projected.x - ndcX) * halfW,
      (projected.y - ndcY) * halfH,
    );
  }
  // `intersectObject` sorts the whole list after appending, so band and
  // surface hits arrive near -> far together.
  if (surface !== null)
    castKept(cursorRaycaster, targets.clip, () =>
      cursorRaycaster.intersectObject(surface, false, cursorHits),
    );
  keepSectioned(cursorHits, targets.clip);
  return resolveBandIntersections(
    cursorHits as unknown as BandIntersection[],
    { band, surface },
    targets.edgeOfSegment,
    targets.bias,
    (hit) => visibleAtOwnPixel(hit, targets),
  );
}

/** One entity a ray through the cursor crosses (Select Other). */
export type StackEntry =
  | { kind: "edge"; index: number; distance: number }
  | { kind: "face"; ordinal: number; distance: number };

const stackHits: Intersection[] = [];

/**
 * EVERYTHING UNDER THE CURSOR, NEAREST FIRST — the list Select Other offers
 * (SolidWorks' Alt-click list, Fusion's click-and-hold). Unlike
 * {@link resolveBandAt}, nothing is refused for being hidden: every edge whose
 * corridor the cursor is in, and every drawn face the ray pierces, once each at
 * its nearest crossing. What the section view removed is not drawn, so it is
 * not listed either, and nor is anything behind the CUT FACE: the list reaches
 * through a model's near walls, but the cut is there to be looked at. `faceColumn` is the surface mesh's all-faces raycast
 * (`faceColumnRaycast`), bound by the caller.
 */
export function stackAt(
  ndcX: number,
  ndcY: number,
  targets: BandProbeTargets,
  faceColumn:
    ((raycaster: Raycaster, intersects: Intersection[]) => void) | null,
): StackEntry[] {
  ndc.set(ndcX, ndcY);
  cursorRaycaster.setFromCamera(ndc, targets.camera);
  stackHits.length = 0;
  cursorRaycaster.intersectObject(targets.band, false, stackHits);
  keepSectioned(stackHits, targets.clip);
  const edges = new Map<number, number>();
  for (const hit of stackHits as BandProbeHit[]) {
    if (typeof hit.faceIndex !== "number") continue;
    const edge = targets.edgeOfSegment[hit.faceIndex];
    if (edge === undefined) continue;
    // Depth of the edge itself, not of where the ray passes it.
    if (hit.pointOnLine !== undefined && capHides(hit.pointOnLine, targets))
      continue;
    const depth =
      hit.pointOnLine === undefined
        ? hit.distance
        : cursorRaycaster.ray.origin.distanceTo(hit.pointOnLine);
    const seen = edges.get(edge);
    if (seen === undefined || depth < seen) edges.set(edge, depth);
  }
  const out: StackEntry[] = [...edges].map(([index, distance]) => ({
    kind: "edge" as const,
    index,
    distance,
  }));
  if (faceColumn !== null) {
    stackHits.length = 0;
    castKept(cursorRaycaster, targets.clip, () =>
      faceColumn(cursorRaycaster, stackHits),
    );
    const faces = new Set<number>();
    for (const hit of stackHits) {
      const ordinal = hit.index;
      if (typeof ordinal !== "number" || faces.has(ordinal)) continue;
      faces.add(ordinal);
      out.push({ kind: "face", ordinal, distance: hit.distance });
    }
  }
  // An edge lies ON the faces it bounds, so at equal depth it comes first:
  // it is the finer, harder-to-hit entity, which is why the list was opened.
  return out.sort(
    (a, b) =>
      a.distance - b.distance ||
      (a.kind === b.kind ? 0 : a.kind === "edge" ? -1 : 1),
  );
}

/**
 * Is a world point in front of every drawn surface at its own pixel, give or
 * take {@link EDGE_VISIBLE_TOLERANCE_PX}? False for a point the section
 * removed. The box select's visibility rule, and the band's.
 */
export function pointVisible(
  point: Vector3,
  camera: Camera,
  height: number,
  surface: Object3D | null,
  clip?: Plane | null,
): boolean {
  if (clip != null && isRemoved(clip, point)) return false;
  if (surface === null) return true;
  projected.copy(point).project(camera);
  if (projected.z > 1) return false;
  const { x, y } = projected;
  const own = clearAt(x, y, point, camera, height, surface, clip);
  if (own !== "cap") return own === "clear";
  // The cut face stops AT the edges it is cut from (a floor's corner seen end
  // on), where one ray is a coin toss. So an edge is behind the cap only when
  // the pixels around it are too.
  const dy = (2 * CAP_RIM_PX) / height;
  const dx = dy / aspectOf(camera);
  return (
    clearAt(x + dx, y, point, camera, height, surface, clip) === "clear" ||
    clearAt(x - dx, y, point, camera, height, surface, clip) === "clear" ||
    clearAt(x, y + dy, point, camera, height, surface, clip) === "clear" ||
    clearAt(x, y - dy, point, camera, height, surface, clip) === "clear"
  );
}

/** How far around an edge's pixel the cut face must reach to hide it, px. */
const CAP_RIM_PX = 1.5;

/** Width over height of the camera's view. */
function aspectOf(camera: Camera): number {
  const c = camera as unknown as {
    isOrthographicCamera?: boolean;
    aspect?: number;
    left?: number;
    right?: number;
    top?: number;
    bottom?: number;
  };
  if (c.isOrthographicCamera === true) {
    return (
      ((c.right ?? 1) - (c.left ?? -1)) / ((c.top ?? 1) - (c.bottom ?? -1))
    );
  }
  return c.aspect ?? 1;
}

/** What stands in front of `point` along the ray through this NDC pixel. */
function clearAt(
  ndcX: number,
  ndcY: number,
  point: Vector3,
  camera: Camera,
  height: number,
  surface: Object3D,
  clip: Plane | null | undefined,
): "clear" | "surface" | "cap" {
  ownNdc.set(ndcX, ndcY);
  ownRaycaster.setFromCamera(ownNdc, camera);
  ownHits.length = 0;
  castKept(ownRaycaster, clip, () =>
    ownRaycaster.intersectObject(surface, false, ownHits),
  );
  const first = ownHits[0];
  if (first === undefined) return "clear";
  const distance = ownRaycaster.ray.origin.distanceTo(point);
  const tolerance =
    EDGE_VISIBLE_TOLERANCE_PX * worldPerPixel(camera, distance, height);
  if (first.distance >= distance - tolerance) return "clear";
  return isSectionCapHit(first) ? "cap" : "surface";
}

/**
 * Is a point behind the section's cut face at its own pixel? The cut face is
 * the first thing a ray from the removed side meets, so "not visible, and the
 * cap is what its own ray met" is the whole question.
 */
function capHides(point: Vector3, targets: BandProbeTargets): boolean {
  const { camera, height, surface, clip } = targets;
  if (surface === null || clip === null || clip === undefined) return false;
  projected.copy(point).project(camera);
  if (
    clearAt(projected.x, projected.y, point, camera, height, surface, clip) !==
    "cap"
  )
    return false;
  return !pointVisible(point, camera, height, surface, clip);
}

/** Is any drawn surface under this NDC point? A box starts only off it. */
export function surfaceAt(
  ndcX: number,
  ndcY: number,
  camera: Camera,
  surface: Object3D | null,
  clip?: Plane | null,
): boolean {
  if (surface === null) return false;
  ndc.set(ndcX, ndcY);
  cursorRaycaster.setFromCamera(ndc, camera);
  cursorHits.length = 0;
  castKept(cursorRaycaster, clip, () =>
    cursorRaycaster.intersectObject(surface, false, cursorHits),
  );
  return cursorHits.length > 0;
}
