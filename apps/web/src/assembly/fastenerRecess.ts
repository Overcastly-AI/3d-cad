/**
 * What a countersink or a counterbore says about the head that goes in it
 * (FASTENER-CSK-RIM, RESEARCH §38). A hole's outer rim is not the hole: past a
 * cone lies the bore, whose diameter says the size, and the cone or the
 * counterbore's wall says which head fits and whether it does.
 */
import type {
  FastenerCatalog,
  FastenerKind,
  FastenerSize,
} from "../api/fasteners";
import type {
  PlannedMember,
  PlannedSeat,
  Rim,
  SeatSide,
  StackPart,
} from "./fasteners";

/** Diameters closer than this are the same hole (mm). */
export const DIAMETER_TOL_MM = 0.02;
/** Points nearer than this to a line or plane are on it (mm). */
export const ON_TOL_MM = 1e-3;
export const PARALLEL_COS = 1 - 1e-6;
/** ISO 10642 lets the head's cone be this much over 90 degrees. */
const ANGLE_TOL_DEG = 2;
/** A head this much above the face still reads as flush (mm). */
const FLUSH_MM = 0.05;

/** How far `rim` lies behind `from`, along the hole; null when it is not on
 * the same axis. Negative is out in front of the face. */
function depthBehind(from: Rim, rim: Rim): number | null {
  if (Math.abs(rim.axis.dot(from.axis)) < PARALLEL_COS) return null;
  const offset = rim.centre.clone().sub(from.centre);
  const depth = -offset.dot(from.axis);
  return offset.addScaledVector(from.axis, depth).length() > ON_TOL_MM
    ? null
    : depth;
}

/** The cone a rim on a face is the wide end of: a countersink or a chamfer. */
export interface Cone {
  /** Where it meets the bore. */
  bore: Rim;
  /** Included angle (degrees). */
  angle: number;
}

export function coneUnder(rims: readonly Rim[], mouth: Rim): Cone | null {
  if (!mouth.onFace) return null;
  let next: Rim[] = [];
  let nearest = Infinity;
  for (const rim of rims) {
    const depth = depthBehind(mouth, rim);
    if (depth === null || depth <= ON_TOL_MM) continue;
    if (depth > nearest + ON_TOL_MM) continue;
    if (depth < nearest - ON_TOL_MM) next = [];
    nearest = Math.min(nearest, depth);
    next.push(rim);
  }
  const [bore, second] = next;
  // A cylinder keeps its diameter and a counterbore ends on a flat floor.
  if (
    bore === undefined ||
    second !== undefined ||
    bore.onFace ||
    bore.diameter >= mouth.diameter - DIAMETER_TOL_MM
  ) {
    return null;
  }
  const slope = (mouth.diameter - bore.diameter) / 2 / nearest;
  return { bore, angle: (2 * Math.atan(slope) * 180) / Math.PI };
}

/** The countersink's outer rim for the rim at its bottom; else `rim` itself. */
export function mouthOf(rims: readonly Rim[], rim: Rim): Rim {
  if (rim.onFace) return rim;
  return rims.find((m) => coneUnder(rims, m)?.bore === rim) ?? rim;
}

/**
 * How far a countersunk head's top stands off the face (mm), negative when it
 * is below: its 90 degree cone meets a rim narrower than the head that much
 * early. The server works out the same (`countersunk_stand_off`).
 */
export const countersunkStandOff = (head: number, rim: number): number =>
  (head - rim) / 2;

const typeOf = (catalog: FastenerCatalog, kind: FastenerKind) =>
  catalog.types.find((type) => type.kind === kind);

const sizeOf = (
  catalog: FastenerCatalog,
  kind: FastenerKind,
  size: FastenerSize,
) => typeOf(catalog, kind)?.sizes.find((row) => row.size === size);

const sameCone = (cone: Cone, angle: number) =>
  Math.abs(cone.angle - angle) <= ANGLE_TOL_DEG;

/** Whether a hole is countersunk for a head of `size`: the head's own angle,
 * and wide enough for the narrowest head the standard allows. A chamfer that
 * only breaks the edge is not. */
export function suitsCountersunk(
  rims: readonly Rim[],
  seat: Rim,
  size: FastenerSize,
  catalog: FastenerCatalog,
): boolean {
  const angle = typeOf(catalog, "countersunk_screw")?.countersunk_angle_deg;
  const row = sizeOf(catalog, "countersunk_screw", size);
  const cone = coneUnder(rims, seat);
  return (
    angle != null &&
    row !== undefined &&
    cone !== null &&
    sameCone(cone, angle) &&
    seat.diameter >= row.width_min_mm - DIAMETER_TOL_MM
  );
}

/** The width of the counterbore a seat lies at the bottom of, or null. */
export function recessWidth(rims: readonly Rim[], seat: Rim): number | null {
  if (!seat.onFace) return null;
  let width = Infinity;
  for (const rim of rims) {
    const depth = depthBehind(seat, rim);
    if (depth === null || Math.abs(depth) > ON_TOL_MM) continue;
    if (rim.diameter <= seat.diameter + DIAMETER_TOL_MM) continue;
    // Its wall rises in front of the seat; a boss's falls away behind it.
    const rises = rims.some((top) => {
      const at = depthBehind(seat, top);
      return (
        at !== null &&
        at < -ON_TOL_MM &&
        Math.abs(top.diameter - rim.diameter) <= DIAMETER_TOL_MM
      );
    });
    if (rises) width = Math.min(width, rim.diameter);
  }
  return Number.isFinite(width) ? width : null;
}

/** Something that does not sit as it should. Sizes in mm. */
export type Misfit =
  /** A countersunk head where there is no countersink. */
  | { why: "no_countersink"; proud: number }
  /** A countersink of another angle: the head touches along one edge only. */
  | { why: "angle"; angle: number; head: number }
  /** The countersink is too narrow for the head to go flush. */
  | { why: "proud"; proud: number }
  /** A flat head, washer or nut no wider than the countersink under it. */
  | { why: "falls_in"; part: MisfitPart; width: number; rim: number }
  /** Wider than the counterbore it goes in. */
  | { why: "recess"; part: MisfitPart; width: number; recess: number };

export type MisfitPart = "head" | "washer" | "nut";

const PART_OF: Record<PlannedMember["role"], MisfitPart> = {
  screw: "head",
  head_washer: "washer",
  nut_washer: "washer",
  nut: "nut",
};

/** What of the fastener does not fit the recesses of the holes it goes in. */
export function misfitsOf(
  members: readonly PlannedMember[],
  seats: readonly PlannedSeat[],
  parts: readonly StackPart[],
  catalog: FastenerCatalog,
): Misfit[] {
  const found = new Map<string, Misfit>();
  const say = (misfit: Misfit) => found.set(JSON.stringify(misfit), misfit);
  const check = (side: SeatSide, roles: readonly PlannedMember["role"][]) => {
    const rims = parts.find((part) => part.id === side.instanceId)?.rims ?? [];
    const { rim } = side;
    const here = members.filter((member) => roles.includes(member.role));
    const cone = coneUnder(rims, rim);
    const recess = recessWidth(rims, rim);
    for (const { role, spec, offset } of here) {
      const width = sizeOf(catalog, spec.kind, spec.size)?.width_mm;
      if (width === undefined) continue;
      const part = spec.kind === "plain_washer" ? "washer" : PART_OF[role];
      const angle = typeOf(catalog, spec.kind)?.countersunk_angle_deg;
      if (recess !== null && width > recess + DIAMETER_TOL_MM) {
        say({ why: "recess", part, width, recess });
      }
      if (angle != null) {
        const proud = countersunkStandOff(width, rim.diameter);
        if (cone === null) say({ why: "no_countersink", proud });
        else if (!sameCone(cone, angle)) {
          say({ why: "angle", angle: cone.angle, head: angle });
        } else if (proud > FLUSH_MM) say({ why: "proud", proud });
      } else if (offset === 0 && cone !== null && width <= rim.diameter) {
        say({ why: "falls_in", part, width, rim: rim.diameter });
      }
    }
  };
  for (const seat of seats) {
    check(seat.near, ["screw", "head_washer"]);
    if (seat.far !== null) check(seat.far, ["nut_washer", "nut"]);
  }
  return [...found.values()];
}
