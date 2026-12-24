/**
 * Cylindrical faces as an assembly pick (ASM-CYL-FACE-ORIGIN): a joint origin
 * on the face's axis, or one side of a Concentric mate. Part-local mm, from the
 * part's own `/overlay`. Pure.
 */
import type { CylindricalFaceSignature, OverlayFace } from "../api/parts";
import type { JointEdgeAt } from "./joints";
import type { Vec3 } from "./placement";

/** A face signature that says where the face starts and ends on its axis. */
export type AxisCylinder = CylindricalFaceSignature & {
  axis_start: Vec3;
  axis_end: Vec3;
  concave: boolean;
};

/** The face's cylinder when it can carry an assembly axis, or null. */
export function axisCylinder(
  face: OverlayFace | undefined,
): AxisCylinder | null {
  const c = face?.cylinder;
  return c?.axis_start != null && c.axis_end != null && c.concave != null
    ? (c as AxisCylinder)
    : null;
}

/** The point an origin takes: an end of the face on its axis, or the middle. */
export function cylinderPoint(
  { axis_start: a, axis_end: b }: AxisCylinder,
  at: JointEdgeAt,
): Vec3 {
  if (at === "start") return a;
  if (at === "end") return b;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
}

/**
 * Whether the face wraps at least half way round, from how far its centroid
 * sits off the axis: 0 for a full turn, 2/pi of the radius at 180 degrees.
 * Those get a standing mark; a fillet's quarter round answers only to hover.
 */
export function wrapsHalfway(cylinder: AxisCylinder): boolean {
  const { axis_start: a, axis_end: b, centroid: c, radius_mm: r } = cylinder;
  const u = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const w = { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z };
  const uu = u.x ** 2 + u.y ** 2 + u.z ** 2;
  if (uu === 0) return false;
  const t = (w.x * u.x + w.y * u.y + w.z * u.z) / uu;
  const off = Math.hypot(w.x - t * u.x, w.y - t * u.y, w.z - t * u.z);
  return off <= r * (2 / Math.PI + 0.01);
}

/** The axis drawn past both ends of the face by its radius, as a segment. */
export function axisSegment(cylinder: AxisCylinder): [Vec3, Vec3] {
  const { axis_start: a, axis_end: b, radius_mm: r } = cylinder;
  const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const k = length === 0 ? 0 : r / length;
  const past = (p: Vec3, q: Vec3): Vec3 => ({
    x: p.x + (p.x - q.x) * k,
    y: p.y + (p.y - q.y) * k,
    z: p.z + (p.z - q.z) * k,
  });
  return [past(a, b), past(b, a)];
}

/** What the face is called: a bore or a shaft, by size. */
export const cylinderName = ({ concave, radius_mm }: AxisCylinder): string =>
  `${concave ? "Bore" : "Shaft"} Ø${Math.round(radius_mm * 200) / 100}`;
