/**
 * PATTERN-GRID view logic: where a pattern's instances go, which are skipped,
 * and how a picked circular axis is named (docs/RESEARCH.md §30).
 *
 * The instance list mirrors the kernel's `linear_placement` /
 * `circular_placement` exactly: instance `(i, j)` is `i` steps along direction
 * 1 (a ring's `k`) plus `j` along direction 2, the seed `(0, 0)` is never
 * listed, and a symmetric direction adds `-1 … -(n-1)`. The viewport draws a
 * marker on each one, and clicking a marker toggles it in `skip` (SolidWorks'
 * Instances to Skip, Fusion's suppress-in-preview).
 *
 * Pure: no DOM, no stores, kernel world frame (Z-up, mm) throughout.
 */
import type {
  CylindricalFaceSignature,
  EdgeSignature,
  PatternAxisRef,
  PatternInstance,
  Vec3,
} from "../api/parts";

/**
 * The most instances one pattern may place, the seed and both directions
 * included: the server's own bound (`MAX_PATTERN_COUNT` in loft-wire), so a
 * longer list is refused here before anything is drawn for it.
 */
export const MAX_PATTERN_COUNT = 500;

/** How a direction's distance reads: step between neighbours, or seed to last. */
export type DistanceType = "spacing" | "extent";

/** One linear direction as the instance math needs it (parsed, mm). */
export interface DirectionSpec {
  direction: Vec3;
  /** The spacing or the extent, per `distanceType`, canonical mm. */
  distanceMm: number;
  count: number;
  distanceType: DistanceType;
  flip: boolean;
  symmetric: boolean;
}

/** A placed instance: its index, its translation from the seed, and whether skipped. */
export interface InstancePlacement {
  i: number;
  j: number;
  /** Where the seed's centre moves to, minus where it is (kernel mm). */
  offset: Vec3;
  /** Rotation about the axis, degrees (circular only; 0 for linear). */
  angleDeg: number;
  skipped: boolean;
}

/** The key a skip list and the markers share. */
export function instanceKey(i: number, j: number): string {
  return `${i},${j}`;
}

/** Indices along one direction, seed first, the far side after (the kernel's order). */
export function directionIndices(count: number, symmetric: boolean): number[] {
  const forward = Array.from({ length: count }, (_, k) => k);
  if (!symmetric) return forward;
  return [...forward, ...Array.from({ length: count - 1 }, (_, k) => -(k + 1))];
}

function unit(v: Vec3): Vec3 | null {
  const length = Math.hypot(v.x, v.y, v.z);
  if (length === 0) return null;
  return { x: v.x / length, y: v.y / length, z: v.z / length };
}

function stepOf(spec: DirectionSpec): number {
  return spec.distanceType === "extent" && spec.count > 1
    ? spec.distanceMm / (spec.count - 1)
    : spec.distanceMm;
}

function signedUnit(spec: DirectionSpec): Vec3 | null {
  const u = unit(spec.direction);
  if (u === null) return null;
  return spec.flip ? { x: -u.x, y: -u.y, z: -u.z } : u;
}

/** Instances a linear row or grid places, in the kernel's order (j outer, i inner). */
export function linearInstances(
  first: DirectionSpec,
  second: DirectionSpec | null,
  skip: readonly PatternInstance[],
): InstancePlacement[] | null {
  const u1 = signedUnit(first);
  if (u1 === null) return null;
  const u2 = second === null ? null : signedUnit(second);
  if (second !== null && u2 === null) return null;
  const step1 = stepOf(first);
  const step2 = second === null ? 0 : stepOf(second);
  const skipped = new Set(skip.map((s) => instanceKey(s.i, s.j ?? 0)));
  const rows =
    second === null ? [0] : directionIndices(second.count, second.symmetric);
  const columns = directionIndices(first.count, first.symmetric);
  const out: InstancePlacement[] = [];
  for (const j of rows) {
    for (const i of columns) {
      if (i === 0 && j === 0) continue;
      const a = step1 * i;
      const b = step2 * j;
      const v2 = u2 ?? { x: 0, y: 0, z: 0 };
      out.push({
        i,
        j,
        offset: {
          x: u1.x * a + v2.x * b,
          y: u1.y * a + v2.y * b,
          z: u1.z * a + v2.z * b,
        },
        angleDeg: 0,
        skipped: skipped.has(instanceKey(i, j)),
      });
    }
  }
  return out;
}

/** Rotate `p` about the axis through `origin` along unit `axis` by `deg` (right-handed). */
export function rotateAbout(
  p: Vec3,
  origin: Vec3,
  axis: Vec3,
  deg: number,
): Vec3 {
  const t = (deg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const v = { x: p.x - origin.x, y: p.y - origin.y, z: p.z - origin.z };
  const dot = axis.x * v.x + axis.y * v.y + axis.z * v.z;
  const cross = {
    x: axis.y * v.z - axis.z * v.y,
    y: axis.z * v.x - axis.x * v.z,
    z: axis.x * v.y - axis.y * v.x,
  };
  return {
    x: origin.x + v.x * c + cross.x * s + axis.x * dot * (1 - c),
    y: origin.y + v.y * c + cross.y * s + axis.y * dot * (1 - c),
    z: origin.z + v.z * c + cross.z * s + axis.z * dot * (1 - c),
  };
}

/** Instances a ring places about `point` / `direction` (already flipped), seed `seedAt`. */
export function circularInstances(
  point: Vec3,
  direction: Vec3,
  angleDeg: number,
  count: number,
  seedAt: Vec3,
  skip: readonly PatternInstance[],
): InstancePlacement[] | null {
  const axis = unit(direction);
  if (axis === null) return null;
  const skipped = new Set(skip.map((s) => s.i));
  const step = angleDeg / count;
  const out: InstancePlacement[] = [];
  for (let k = 1; k < count; k += 1) {
    const to = rotateAbout(seedAt, point, axis, step * k);
    out.push({
      i: k,
      j: 0,
      offset: { x: to.x - seedAt.x, y: to.y - seedAt.y, z: to.z - seedAt.z },
      angleDeg: step * k,
      skipped: skipped.has(k),
    });
  }
  return out;
}

/** `skip` with instance `(i, j)` toggled, in a stable (i, j) order. */
export function toggleSkip(
  skip: readonly PatternInstance[],
  i: number,
  j: number,
): PatternInstance[] {
  const key = instanceKey(i, j);
  const has = skip.some((s) => instanceKey(s.i, s.j ?? 0) === key);
  const next = has
    ? skip.filter((s) => instanceKey(s.i, s.j ?? 0) !== key)
    : [...skip, { i, j }];
  return next
    .map((s) => ({ i: s.i, j: s.j ?? 0 }))
    .sort((a, b) => a.j - b.j || a.i - b.i);
}

/** The skip list as the wire wants it: only instances that exist, `j` left out at 0. */
export function wireSkip(
  skip: readonly PatternInstance[],
  exists: (i: number, j: number) => boolean,
): PatternInstance[] {
  return skip
    .filter((s) => !(s.i === 0 && (s.j ?? 0) === 0) && exists(s.i, s.j ?? 0))
    .map((s) => ((s.j ?? 0) === 0 ? { i: s.i } : { i: s.i, j: s.j ?? 0 }));
}

/** A picked circular axis held by the form: the ref to store, and how it reads. */
export interface PickedAxis {
  ref: PatternAxisRef;
  /** What the chip says: "Z axis", "Edge", "Ø20 cylindrical face". */
  label: string;
  /** A point on the axis and its direction when picked (written to the params). */
  point: Vec3;
  direction: Vec3;
}

const ORIGIN_AXES: Record<"X" | "Y" | "Z", Vec3> = {
  X: { x: 1, y: 0, z: 0 },
  Y: { x: 0, y: 1, z: 0 },
  Z: { x: 0, y: 0, z: 1 },
};

/** The largest-magnitude component made positive (the kernel's tie-break). */
export function canonicalSense(v: Vec3): Vec3 {
  const largest = [v.x, v.y, v.z].reduce((a, b) =>
    Math.abs(b) > Math.abs(a) ? b : a,
  );
  return largest < 0 ? { x: -v.x, y: -v.y, z: -v.z } : v;
}

/** An origin axis as a picked axis. */
export function originAxisPick(axis: "X" | "Y" | "Z"): PickedAxis {
  return {
    ref: { kind: "origin_axis", axis },
    label: `${axis} axis`,
    point: { x: 0, y: 0, z: 0 },
    direction: ORIGIN_AXES[axis],
  };
}

/** A cylindrical face's axis as a picked axis, anchored on `anchorId`. */
export function cylinderAxisPick(
  signature: CylindricalFaceSignature,
  anchorId: string,
): PickedAxis {
  const diameter = Number((signature.radius_mm * 2).toFixed(3));
  return {
    ref: {
      kind: "cylinder_face",
      anchor: { kind: "feature", feature_id: anchorId },
      signature,
    },
    label: `Ø${diameter} cylindrical face`,
    point: signature.axis_origin,
    direction: canonicalSense(signature.axis_dir),
  };
}

/** The plane normal of a sampled circle (three well-spread polyline points), or null. */
function circleNormal(polyline: readonly Vec3[], centre: Vec3): Vec3 | null {
  if (polyline.length < 3) return null;
  const a = polyline[0] as Vec3;
  const b = polyline[Math.floor(polyline.length / 4)] as Vec3;
  const u = { x: a.x - centre.x, y: a.y - centre.y, z: a.z - centre.z };
  const v = { x: b.x - centre.x, y: b.y - centre.y, z: b.z - centre.z };
  return unit({
    x: u.y * v.z - u.z * v.y,
    y: u.z * v.x - u.x * v.z,
    z: u.x * v.y - u.y * v.x,
  });
}

/**
 * A straight or circular edge as a picked axis, or null for any other curve.
 *
 * A straight edge is its own line, sensed from `end_a` to `end_b`. A full
 * circle's centre is the midpoint of its seam point `end_a` and the opposite
 * `midpoint`; its normal comes from the overlay's sampled polyline. The kernel
 * re-derives both from the B-rep on every rebuild, so these are only the
 * preview's values and the stored SENSE.
 */
export function edgeAxisPick(
  signature: EdgeSignature,
  anchorId: string,
  polyline: readonly Vec3[] = [],
): PickedAxis | null {
  const ref: PatternAxisRef = {
    kind: "subshape",
    feature_id: anchorId,
    subshape_type: "edge",
    selector: { selector_version: 1, signature },
  };
  const a = signature.end_a;
  const b = signature.end_b;
  if (signature.curve === "line") {
    const d = unit({ x: b.x - a.x, y: b.y - a.y, z: b.z - a.z });
    if (d === null) return null;
    return { ref, label: "Edge", point: a, direction: d };
  }
  if (signature.curve !== "circle") return null;
  const m = signature.midpoint;
  const centre = { x: (a.x + m.x) / 2, y: (a.y + m.y) / 2, z: (a.z + m.z) / 2 };
  const normal = circleNormal(polyline, centre) ?? { x: 0, y: 0, z: 1 };
  const diameter = Number(
    Math.hypot(a.x - m.x, a.y - m.y, a.z - m.z).toFixed(3),
  );
  return {
    ref,
    label: `Ø${diameter} circular edge`,
    point: centre,
    direction: canonicalSense(normal),
  };
}

/** How a stored axis ref reads on the chip when an existing pattern opens. */
export function storedAxisPick(
  ref: PatternAxisRef,
  point: Vec3,
  direction: Vec3,
): PickedAxis {
  if (ref.kind === "origin_axis")
    return { ...originAxisPick(ref.axis), direction };
  if (ref.kind === "cylinder_face") {
    return {
      ...cylinderAxisPick(ref.signature, ref.anchor.feature_id),
      point,
      direction,
    };
  }
  const edge = edgeAxisPick(ref.selector.signature, ref.feature_id);
  return { ref, label: edge?.label ?? "Edge", point, direction };
}
