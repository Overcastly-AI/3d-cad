/**
 * WHICH EDGES A SELECTION BOX TAKES in the part workspace: those whose
 * projected polyline passes the box rule (`boxSelect.ts`) and that can be SEEN
 * somewhere inside the box. A box takes what is visible, not what is behind,
 * Fusion's and SolidWorks' default; and never what the section view removed.
 */
import { Vector3, type Camera, type Object3D, type Plane } from "three";

import {
  type BoxDrag,
  type BoxMode,
  type Rect,
  normalise,
  polylineTaken,
  segmentSpan,
} from "./boxSelect";
import { pointVisible } from "./edgeBandProbe";

/** Spacing of the visibility samples along an edge's span in the box (px). */
const SAMPLE_PX = 6;
/** Most samples one segment gets: a raycast each, and a long edge is many. */
const MAX_SAMPLES = 64;

export interface BoxScene {
  camera: Camera;
  /** The canvas in client px, the frame the drag is in. */
  canvas: Rect;
  /** The drawn surface that hides edges, or null when there is none. */
  surface: Object3D | null;
  clip: Plane | null;
}

export interface BoxEdge {
  index: number;
  /** The edge's polyline in world space. */
  points: readonly Vector3[];
}

const projected = new Vector3();
const inCamera = new Vector3();
const sample = new Vector3();

/** Homogeneous w of a world point: its view depth in perspective, 1 in ortho. */
function viewW(camera: Camera, point: Vector3): number {
  if ("isOrthographicCamera" in camera) return 1;
  return -inCamera.copy(point).applyMatrix4(camera.matrixWorldInverse).z;
}

export function edgesInBox(
  edges: readonly BoxEdge[],
  drag: BoxDrag,
  mode: BoxMode,
  { camera, canvas, surface, clip }: BoxScene,
): number[] {
  const width = canvas.right - canvas.left;
  const height = canvas.bottom - canvas.top;
  const rect = normalise(drag);

  const seenInBox = (points: readonly Vector3[], flat: readonly number[]) => {
    for (let i = 0; i + 1 < points.length; i += 1) {
      const a = points[i] as Vector3;
      const b = points[i + 1] as Vector3;
      const ax = flat[2 * i] as number;
      const ay = flat[2 * i + 1] as number;
      const bx = flat[2 * i + 2] as number;
      const by = flat[2 * i + 3] as number;
      // Only the stretch INSIDE the box is asked: a straight edge has two
      // vertices, and neither they nor its middle need be in the box.
      const span = segmentSpan(rect, ax, ay, bx, by);
      if (span === null) continue;
      const [s0, s1] = span;
      const lengthPx = Math.hypot(bx - ax, by - ay) * (s1 - s0);
      const steps = Math.min(
        MAX_SAMPLES,
        Math.max(2, Math.ceil(lengthPx / SAMPLE_PX)),
      );
      const wa = viewW(camera, a);
      const wb = viewW(camera, b);
      for (let k = 0; k <= steps; k += 1) {
        const s = s0 + ((s1 - s0) * k) / steps;
        // Even on SCREEN is not even along the edge under perspective.
        const t = (s * wa) / ((1 - s) * wb + s * wa);
        sample.lerpVectors(a, b, t);
        if (pointVisible(sample, camera, height, surface, clip)) return true;
      }
    }
    return false;
  };

  const taken: number[] = [];
  for (const { index, points } of edges) {
    const flat: number[] = [];
    let behind = false;
    for (const point of points) {
      projected.copy(point).project(camera);
      if (projected.z > 1) behind = true;
      flat.push(
        canvas.left + ((projected.x + 1) / 2) * width,
        canvas.top + ((1 - projected.y) / 2) * height,
      );
    }
    if (behind || !polylineTaken(flat, drag, mode)) continue;
    if (seenInBox(points, flat)) taken.push(index);
  }
  return taken;
}
