/**
 * A body's own axes and corner, read off its mesh, so its grain is fixed to it.
 *
 * `length` is the longest way through the body, `thickness` the shortest. The
 * axes are the directions its flat faces look in, so a rafter's grain follows
 * the rafter and not the plumb cut on its end; a round body has none, and takes
 * the direction its surface faces least (a dowel's own axis).
 *
 * The corner is the body's, not the part's origin: moving the body carries its
 * grain with it, and making it longer adds wood at the end that grew. Axes are
 * signed the same way whatever order the faces come in, so a rebuild that
 * renumbers them changes nothing.
 */
import type { BufferGeometry } from "three";

import { faceStarts } from "../glbGeometry";

type Vec = readonly [number, number, number];

export interface BodyFrame {
  length: Vec;
  width: Vec;
  thickness: Vec;
  /** The body's lowest corner along those axes. */
  corner: Vec;
}

/** Two directions this close (cosine) are one, and this far are square. */
const SAME = 0.9995;
const SQUARE = 0.02;
/** A body whose largest flat direction has less of its surface is round. */
const FLAT_SHARE = 0.12;
/** Extents this close are equal, so a tie is settled by direction, not noise. */
const TIE = 1.01;

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec): Vec => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** The one of `a` and `-a` whose largest component is positive. */
function signed(a: Vec): Vec {
  const [x, y, z] = a.map(Math.abs) as unknown as Vec;
  const lead =
    x >= y - 1e-6 && x >= z - 1e-6 ? a[0] : y >= z - 1e-6 ? a[1] : a[2];
  return lead < 0 ? [-a[0], -a[1], -a[2]] : a;
}
/** A direction square to *a*, the same one every time. */
function squareTo(a: Vec): Vec {
  const [x, y, z] = a.map(Math.abs) as unknown as Vec;
  const helper: Vec =
    x <= y && x <= z ? [1, 0, 0] : y <= z ? [0, 1, 0] : [0, 0, 1];
  return unit(cross(cross(a, helper), a));
}

/** The direction a round body's surface faces least: its axis. The smallest
 * eigenvector of the area-weighted normal covariance, by power iteration. */
function leastFaced(m: readonly number[], total: number): Vec {
  // (total * I - M) has the same eigenvectors, the smallest now the largest.
  const [xx, yy, zz, xy, xz, yz] = m as unknown as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  let v: Vec = [0.48, 0.62, 0.62];
  for (let i = 0; i < 60; i += 1) {
    v = unit([
      (total - xx) * v[0] - xy * v[1] - xz * v[2],
      -xy * v[0] + (total - yy) * v[1] - yz * v[2],
      -xz * v[0] - yz * v[1] + (total - zz) * v[2],
    ]);
  }
  return v;
}

export function bodyFrame(
  geometry: BufferGeometry,
  faces: readonly number[],
): BodyFrame {
  const position = geometry.getAttribute("position");
  const index = geometry.getIndex();
  const starts = faceStarts(geometry);
  const flat: { n: Vec; area: number }[] = [];
  const m = [0, 0, 0, 0, 0, 0];
  let total = 0;
  const at = (k: number): Vec => {
    const v = index === null ? k : index.getX(k);
    return [position.getX(v), position.getY(v), position.getZ(v)];
  };
  for (const face of faces) {
    // A flat face adds one direction; a curved one only its triangles' areas.
    let first: Vec | null = null;
    let isFlat = true;
    let faceArea = 0;
    const end = starts[face + 1] ?? 0;
    for (let k = starts[face] ?? 0; k + 2 < end; k += 3) {
      const [a, b, c] = [at(k), at(k + 1), at(k + 2)];
      const raw = cross(
        [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
        [c[0] - a[0], c[1] - a[1], c[2] - a[2]],
      );
      const area = Math.hypot(...raw);
      if (area < 1e-9) continue;
      const n = unit(raw);
      if (first === null) first = n;
      else if (Math.abs(dot(first, n)) < SAME) isFlat = false;
      faceArea += area;
      m[0]! += area * n[0] * n[0];
      m[1]! += area * n[1] * n[1];
      m[2]! += area * n[2] * n[2];
      m[3]! += area * n[0] * n[1];
      m[4]! += area * n[0] * n[2];
      m[5]! += area * n[1] * n[2];
    }
    total += faceArea;
    if (first === null || !isFlat) continue;
    const n = signed(first);
    const known = flat.find((one) => Math.abs(dot(one.n, n)) > SAME);
    if (known === undefined) flat.push({ n, area: faceArea });
    else known.area += faceArea;
  }

  let axes: [Vec, Vec, Vec];
  const main = flat.reduce<{ n: Vec; area: number } | null>(
    (best, one) => (best === null || one.area > best.area * 1.001 ? one : best),
    null,
  );
  if (main !== null && main.area > total * FLAT_SHARE) {
    const side = flat
      .filter((one) => Math.abs(dot(one.n, main.n)) < SQUARE)
      .reduce<{ n: Vec; area: number } | null>(
        (best, one) =>
          best === null || one.area > best.area * 1.001 ? one : best,
        null,
      );
    const second = side === null ? squareTo(main.n) : side.n;
    const third = unit(cross(main.n, second));
    axes = [main.n, unit(cross(third, main.n)), third];
  } else {
    const axis = leastFaced(m, total);
    const second = squareTo(signed(axis));
    axes = [axis, second, cross(axis, second)];
  }
  const signedAxes = axes.map(signed) as [Vec, Vec, Vec];

  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const face of faces) {
    const end = starts[face + 1] ?? 0;
    for (let k = starts[face] ?? 0; k < end; k += 1) {
      const p = at(k);
      signedAxes.forEach((axis, i) => {
        const d = dot(axis, p);
        if (d < low[i]!) low[i] = d;
        if (d > high[i]!) high[i] = d;
      });
    }
  }
  const rank = (axis: Vec) =>
    Math.abs(axis[0]) * 3 + Math.abs(axis[1]) * 2 + Math.abs(axis[2]);
  // Longest first, by leaps: extents within a percent count as equal and the
  // direction decides, so a square plate's grain does not flip with a hole.
  const order = [0, 1, 2].sort((a, b) => {
    const [ea, eb] = [high[a]! - low[a]!, high[b]! - low[b]!];
    if (Math.max(ea, eb) > Math.min(ea, eb) * TIE + 1e-6) return eb - ea;
    return rank(signedAxes[b]!) - rank(signedAxes[a]!);
  }) as [number, number, number];
  return {
    length: signedAxes[order[0]]!,
    width: signedAxes[order[1]]!,
    thickness: signedAxes[order[2]]!,
    corner: [low[order[0]]!, low[order[1]]!, low[order[2]]!],
  };
}

/** Where along the material a body was cut from, in mm, by its id: two studs
 * side by side are not the same board twice. The same id is always the same. */
export function cutFrom(id: string): readonly [number, number] {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return [((h >>> 0) % 4096) * 1.7, ((h >>> 12) % 1024) * 0.9];
}
