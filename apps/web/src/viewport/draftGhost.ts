/**
 * THE DRAFTED BODY, BEFORE IT IS WRITTEN (benchmark 2026-12, enclosure 1:
 * "the preview is two large protractor gauges, not the drafted body").
 *
 * A draft turns each picked planar face about the line where it meets the
 * neutral plane. A point of the face at height `h` above that plane (along the
 * pull direction `d`) therefore moves INTO the body, along `-n`, by
 * `h * tan(angle)`; a positive angle narrows the end the pull points at
 * (`DraftParamsV1`'s sign convention). A vertex shared by several picked faces
 * (a box's vertical corner) takes every face's move, so two perpendicular
 * sides meet where the two turned planes do: the draft-frustum golden's top is
 * 40 - 2 * 20 * tan(5 deg) = 36.5005 mm across, and so is this.
 *
 * It is exact for the everyday case (faces parallel to the pull: the walls of
 * a moulded part) and an approximation for a face already inclined to it,
 * which is what a preview may be. Only the vertices are moved, on a copy of the
 * drawn mesh, in the kernel's frame; the scene's frame is converted at the
 * edges of this function.
 */
import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";

import type { PlanarFaceSignature } from "../api/parts";
import {
  occtToSceneTuple,
  PLANE_AXES,
  sceneToOcctTuple,
  type DatumPlaneName,
} from "../sketch/plane";

export interface DraftGhostNeutral {
  base: DatumPlaneName;
  offsetMm: number;
  flip: boolean;
}

/** A mesh vertex this close to a picked face's plane lies on that face, mm. */
const ON_PLANE_MM = 1e-2;

type V3 = [number, number, number];

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Move one kernel-frame point as the draft moves it. */
export function draftPoint(
  point: V3,
  faces: readonly PlanarFaceSignature[],
  neutral: DraftGhostNeutral,
  angleDeg: number,
): V3 {
  const base = PLANE_AXES[neutral.base].normal as V3;
  const sign = neutral.flip ? -1 : 1;
  const pull: V3 = [base[0] * sign, base[1] * sign, base[2] * sign];
  const origin: V3 = [
    base[0] * neutral.offsetMm,
    base[1] * neutral.offsetMm,
    base[2] * neutral.offsetMm,
  ];
  const t = Math.tan((angleDeg * Math.PI) / 180);
  const h = dot(
    [point[0] - origin[0], point[1] - origin[1], point[2] - origin[2]],
    pull,
  );
  const out: V3 = [point[0], point[1], point[2]];
  for (const face of faces) {
    const n: V3 = [face.normal.x, face.normal.y, face.normal.z];
    const c: V3 = [face.centroid.x, face.centroid.y, face.centroid.z];
    const off = dot([point[0] - c[0], point[1] - c[1], point[2] - c[2]], n);
    if (Math.abs(off) > ON_PLANE_MM) continue;
    out[0] -= n[0] * h * t;
    out[1] -= n[1] * h * t;
    out[2] -= n[2] * h * t;
  }
  return out;
}

/**
 * A copy of the drawn body (scene frame, mm) with every vertex on a picked
 * face moved as the draft moves it, or null with nothing to show.
 */
export function buildDraftGhost(
  body: BufferGeometry,
  faces: readonly PlanarFaceSignature[],
  neutral: DraftGhostNeutral,
  angleDeg: number,
): { geometry: BufferGeometry; moved: number } | null {
  const position = body.getAttribute("position");
  if (position === undefined || faces.length === 0 || angleDeg === 0) {
    return null;
  }
  // A taper that carries a point further than the body is across has folded
  // the drafted walls through each other: the kernel refuses that draft
  // (`draft_failed`), so the honest preview is none rather than a spike.
  body.computeBoundingBox();
  const reach = body.boundingBox?.getSize(new Vector3()).length() ?? 0;
  const moved = new Float32Array(position.count * 3);
  let count = 0;
  for (let i = 0; i < position.count; i += 1) {
    const occt = sceneToOcctTuple([
      position.getX(i),
      position.getY(i),
      position.getZ(i),
    ]) as V3;
    const drafted = draftPoint(occt, faces, neutral, angleDeg);
    if (drafted.some((value, axis) => value !== occt[axis])) count += 1;
    const travel = Math.hypot(
      drafted[0] - occt[0],
      drafted[1] - occt[1],
      drafted[2] - occt[2],
    );
    if (travel > reach) return null;
    const scene = occtToSceneTuple(drafted);
    moved[i * 3] = scene[0];
    moved[i * 3 + 1] = scene[1];
    moved[i * 3 + 2] = scene[2];
  }
  const ghost = new BufferGeometry();
  ghost.setAttribute("position", new Float32BufferAttribute(moved, 3));
  const index = body.getIndex();
  if (index !== null) ghost.setIndex(index.clone());
  ghost.computeVertexNormals();
  return { geometry: ghost, moved: count };
}
