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
import type { Camera, Intersection, Object3D } from "three";

import { resolveBandIntersections, type BandIntersection } from "./edgeBand";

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
  if (targets.surface === null) return true;
  projected.copy(point).project(targets.camera);
  ownNdc.set(projected.x, projected.y);
  ownRaycaster.setFromCamera(ownNdc, targets.camera);
  ownHits.length = 0;
  ownRaycaster.intersectObject(targets.surface, false, ownHits);
  const first = ownHits[0];
  if (first === undefined) return true;
  const distance = ownRaycaster.ray.origin.distanceTo(point);
  const tolerance =
    EDGE_VISIBLE_TOLERANCE_PX *
    worldPerPixel(targets.camera, distance, targets.height);
  return first.distance >= distance - tolerance;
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
    cursorRaycaster.intersectObject(surface, false, cursorHits);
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
 * its nearest crossing. `faceColumn` is the surface mesh's all-faces raycast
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
  const edges = new Map<number, number>();
  for (const hit of stackHits as BandProbeHit[]) {
    if (typeof hit.faceIndex !== "number") continue;
    const edge = targets.edgeOfSegment[hit.faceIndex];
    if (edge === undefined) continue;
    // Depth of the edge itself, not of where the ray passes it.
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
    faceColumn(cursorRaycaster, stackHits);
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

const pointRaycaster = new Raycaster();
const pointNdc = new Vector2();
const pointHits: Intersection[] = [];

/**
 * Is a world point in front of every drawn surface at its own pixel? The box
 * select's visibility rule, by the same tolerance the band uses for an edge
 * at its own pixel ({@link EDGE_VISIBLE_TOLERANCE_PX}).
 */
export function pointVisible(
  point: Vector3,
  camera: Camera,
  height: number,
  surface: Object3D | null,
): boolean {
  if (surface === null) return true;
  projected.copy(point).project(camera);
  if (projected.z > 1) return false;
  pointNdc.set(projected.x, projected.y);
  pointRaycaster.setFromCamera(pointNdc, camera);
  pointHits.length = 0;
  pointRaycaster.intersectObject(surface, false, pointHits);
  const first = pointHits[0];
  if (first === undefined) return true;
  const distance = pointRaycaster.ray.origin.distanceTo(point);
  const tolerance =
    EDGE_VISIBLE_TOLERANCE_PX * worldPerPixel(camera, distance, height);
  return first.distance >= distance - tolerance;
}
