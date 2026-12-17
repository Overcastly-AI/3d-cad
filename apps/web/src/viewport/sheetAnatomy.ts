/**
 * The sketcher's sheet anatomy, shared by `SketchScene.tsx` and
 * `DatumFeatureSheet.tsx`: the coplanar-decal bias, a sheet's edge buffer, its
 * orientation, and the press timing that tells a click from a drag.
 */
import { Matrix4, Quaternion, Vector3 } from "three";

import { type PointerGesture } from "../sketch/clickIntent";
import { planeToWorld, type PlaneBasis } from "../sketch/plane";

/**
 * Coplanar-decal depth bias for the sketcher's sheet meshes. Polygon offset is
 * expressed in DEPTH-BUFFER units and is slope-scaled, so unlike a world-mm
 * lift it holds at any zoom and any viewing angle — which is precisely the job
 * it was invented for.
 */
export const COPLANAR_DECAL = {
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2,
} as const;

/**
 * The four edges of a square sheet of `sizeMm`, on `basis`, as a positions
 * buffer. Shared by the pick sheets and the offset hint sheet — the same eight
 * lines were written out twice, which is how one of them ends up scaled and
 * the other does not.
 */
export function sheetEdgePositions(
  basis: PlaneBasis,
  sizeMm: number,
): Float32Array {
  const s = sizeMm / 2;
  const corners = [
    { x: -s, y: -s },
    { x: s, y: -s },
    { x: s, y: s },
    { x: -s, y: s },
  ];
  const positions = new Float32Array(4 * 6);
  corners.forEach((corner, i) => {
    const next = corners[(i + 1) % 4] ?? corner;
    positions.set(planeToWorld(basis, corner), i * 6);
    positions.set(planeToWorld(basis, next), i * 6 + 3);
  });
  return positions;
}

/**
 * Press timing for the click/drag discriminator. r3f's `e.delta` reports the
 * travel but not the duration, and duration is half of what separates a
 * trackpad wobble from a deliberate flick-pan (see `sketch/clickIntent.ts`), so
 * the press time is recorded here and read back on the click.
 *
 * A module-level ref rather than component state on purpose: a pointer press is
 * a global, singular thing, both call sites below need it, and re-rendering the
 * scene on pointerdown would cost a frame in the middle of a gesture.
 */
export const pressedAt = { current: null as number | null };

/** Remember when this press started (any button, any target in the scene). */
export function notePressStart(event: {
  nativeEvent: { timeStamp: number };
}): void {
  pressedAt.current = event.nativeEvent.timeStamp;
}

/** The gesture this click event completes — travel plus press duration. */
export function gestureOf(event: {
  delta: number;
  nativeEvent: { timeStamp: number };
}): PointerGesture {
  const start = pressedAt.current;
  return {
    travelPx: event.delta,
    durationMs: start === null ? null : event.nativeEvent.timeStamp - start,
  };
}

/** Quaternion orienting local XY (+Z normal) onto the plane basis. */
export function planeQuaternion(basis: PlaneBasis): Quaternion {
  const { u, v, normal } = basis;
  const matrix = new Matrix4().makeBasis(
    new Vector3(...u),
    new Vector3(...v),
    new Vector3(...normal),
  );
  return new Quaternion().setFromRotationMatrix(matrix);
}
