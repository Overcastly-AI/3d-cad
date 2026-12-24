/**
 * Insert fastener, the pure half (FASTENER-LIBRARY, RESEARCH §36): what a
 * picked hole says about the fastener that goes in it.
 *
 * A pick is a round rim. From the parts' own pick geometry this reads the
 * hole's diameter, where it opens, and every hole in line with it through the
 * stack, and derives the two defaults SolidWorks' Smart Fasteners and Fusion's
 * Insert Fastener derive: the size the hole was made for, and a length that
 * reaches. Both are only defaults; the kernel seats the fastener and the user
 * may choose any size or length the standard lists. A screw may bring a stack
 * with it (FASTENER-STACKS, RESEARCH §38): a washer under the head, and a nut,
 * with a washer or without, where the hole comes out. A countersink or a
 * counterbore says which head goes in it (FASTENER-CSK-RIM, `fastenerRecess`).
 */
import { Quaternion, Vector3 } from "three";

import type {
  FastenerCatalog,
  FastenerKind,
  FastenerRole,
  FastenerSize,
  FastenerSpec,
  FastenerStack,
} from "../api/fasteners";
import { offeredEdges, type OverlayResult } from "../api/measure";
import type { EdgeSignature, FeatureTreeResponse } from "../api/parts";
import {
  coneUnder,
  countersunkStandOff,
  DIAMETER_TOL_MM,
  misfitsOf,
  type Misfit,
  mouthOf,
  ON_TOL_MM,
  PARALLEL_COS,
  suitsCountersunk,
} from "./fastenerRecess";
import { circleCentre } from "./joints";
import type { Placement, Vec3 } from "./placement";

/** Parts whose faces are this close are clamped together (mm). */
const CLAMPED_GAP_MM = 0.05;

/** One round edge of a part, in the part's own frame. */
export interface Rim {
  /** Overlay edge index. */
  index: number;
  signature: EdgeSignature;
  centre: Vector3;
  diameter: number;
  /** Unit axis, out of the planar face around the rim when there is one. */
  axis: Vector3;
  /** The rim bounds a planar face, so `axis` points out of the body. */
  onFace: boolean;
}

/** A thread the Hole feature cut, by the bore it drilled. */
export interface HoleCallout {
  diameter: number;
  nominal: number;
  pitch: number;
}

/** A placed part as the hole reading needs it. */
export interface StackPart {
  id: string;
  placement: Placement;
  rims: readonly Rim[];
  callouts: readonly HoleCallout[];
  /** A library screw or bolt: it fills a hole, it does not lengthen the stack. */
  isScrew: boolean;
}

/** A hole picked for a fastener. */
export interface PickedHole {
  instanceId: string;
  index: number;
  signature: EdgeSignature;
  /** Set for the hole a fastener being changed is in. */
  placed?: {
    /** It faces the other way from the one the dialog is open on. */
    turned: boolean;
    /** It has a nut, which stays unless the user takes it away. */
    nut: boolean;
  };
}

export const holeKey = (hole: Pick<PickedHole, "instanceId" | "index">) =>
  `${hole.instanceId}:${hole.index}`;

const vec = (p: Vec3) => new Vector3(p.x, p.y, p.z);

const rimCache = new WeakMap<OverlayResult, Rim[]>();

/** Every round edge of a part (cached per overlay). */
export function readRims(overlay: OverlayResult): Rim[] {
  const cached = rimCache.get(overlay);
  if (cached !== undefined) return cached;
  const planes = overlay.faces.flatMap((face) =>
    face.signature == null
      ? []
      : [
          {
            normal: vec(face.signature.normal).normalize(),
            point: vec(face.signature.centroid),
          },
        ],
  );
  const rims = offeredEdges(overlay.edges).flatMap(({ edge, index }): Rim[] => {
    if (edge.signature.curve !== "circle") return [];
    const line = edge.polyline;
    const a = line[0];
    const b = line[Math.floor(line.length / 3)];
    const c = line[Math.floor((2 * line.length) / 3)];
    if (a === undefined || b === undefined || c === undefined) return [];
    const centre = vec(circleCentre(edge.signature));
    const axis = vec(b)
      .sub(vec(a))
      .cross(vec(c).sub(vec(a)));
    if (axis.lengthSq() < 1e-12) return [];
    axis.normalize();
    const face = planes.find(
      (plane) =>
        Math.abs(plane.normal.dot(axis)) > PARALLEL_COS &&
        Math.abs(plane.normal.dot(centre.clone().sub(plane.point))) < ON_TOL_MM,
    );
    return [
      {
        index,
        signature: edge.signature,
        centre,
        diameter: 2 * centre.distanceTo(vec(a)),
        axis: face === undefined ? axis : face.normal.clone(),
        onFace: face !== undefined,
      },
    ];
  });
  rimCache.set(overlay, rims);
  return rims;
}

/** The threads a part's Hole features cut (a hole kept in the tree but rolled
 * back or suppressed is not in the body). */
export function calloutsOf(
  features: readonly FeatureTreeResponse["features"][number]["feature"][],
): HoleCallout[] {
  return features.flatMap((feature) => {
    if (feature.type !== "hole" || feature.params.thread == null) return [];
    const { diameter_mm, thread } = feature.params;
    return [
      {
        diameter: diameter_mm,
        nominal: thread.nominal_diameter_mm,
        pitch: thread.pitch_mm,
      },
    ];
  });
}

/**
 * The rim a fastener picked at `index` seats on. The top rim of a counterbore
 * stands for the hole at its bottom: the head goes down onto the counterbore's
 * floor, not over the mouth. The rim where a countersink meets its bore stands
 * for the countersink's own. Any other rim is its own seat.
 */
export function seatRim(
  rims: readonly Rim[],
  index: number,
  suits: (diameter: number) => boolean,
): Rim | null {
  const at = rims.find((rim) => rim.index === index);
  if (at === undefined) return null;
  const picked = mouthOf(rims, at);
  if (!picked.onFace) return picked;
  let best: Rim | null = null;
  let bestDepth = Infinity;
  for (const rim of rims) {
    if (!rim.onFace || rim.diameter >= picked.diameter - DIAMETER_TOL_MM) {
      continue;
    }
    // Same axis, looking the same way: the counterbore's floor.
    if (rim.axis.dot(picked.axis) < PARALLEL_COS) continue;
    const offset = rim.centre.clone().sub(picked.centre);
    const depth = -offset.dot(picked.axis);
    if (depth <= ON_TOL_MM || depth >= bestDepth) continue;
    if (offset.addScaledVector(picked.axis, depth).length() > ON_TOL_MM) {
      continue;
    }
    if (!suits(boreDiameter(rims, rim))) continue;
    best = rim;
    bestDepth = depth;
  }
  return best ?? picked;
}

/** The hole behind a rim: past the countersink or chamfer it is the edge of. */
export const boreDiameter = (rims: readonly Rim[], rim: Rim): number =>
  coneUnder(rims, rim)?.bore.diameter ?? rim.diameter;

/** What a hole's diameter says about the thread that goes in it. */
export interface HoleFit {
  size: FastenerSize;
  /** `tapped`: the thread is in the hole; `clearance`: it passes through. */
  kind: "tapped" | "clearance";
  /** Said by the Hole feature, not read off the diameter. */
  callout: boolean;
}

const within = (d: number, low: number, high: number) =>
  d >= low - DIAMETER_TOL_MM && d <= high + DIAMETER_TOL_MM;

/**
 * The size a hole was made for: the Hole feature's own thread when it was
 * tapped, else the ISO 273 clearance range its diameter falls in, else a
 * tapping bore (ISO 965-2), else a close hole a little over nominal. Null when
 * no library size fits, or the feature says a thread the library does not hold.
 */
export function fitOfHole(
  diameter: number,
  callouts: readonly HoleCallout[],
  catalog: FastenerCatalog,
): HoleFit | null {
  const said = callouts.find((c) => within(diameter, c.diameter, c.diameter));
  if (said !== undefined) {
    const row = catalog.holes.find(
      (h) =>
        h.nominal_diameter_mm === said.nominal && h.pitch_mm === said.pitch,
    );
    return row === undefined
      ? null
      : { size: row.size, kind: "tapped", callout: true };
  }
  const clearance = catalog.holes.find((h) =>
    within(diameter, h.clearance_fine_mm, h.clearance_coarse_mm),
  );
  if (clearance !== undefined) {
    return { size: clearance.size, kind: "clearance", callout: false };
  }
  const tapped = catalog.holes.find((h) =>
    within(diameter, h.tapped_min_mm, h.tapped_max_mm),
  );
  if (tapped !== undefined) {
    return { size: tapped.size, kind: "tapped", callout: false };
  }
  const close = catalog.holes.find((h) =>
    within(diameter, h.nominal_diameter_mm, h.clearance_fine_mm),
  );
  return close === undefined
    ? null
    : { size: close.size, kind: "clearance", callout: false };
}

/** How a hole takes a fastener of the chosen size: `loose` is wider than the
 * size's clearance holes, `tight` too small for it to go through. */
export type HoleTakes = "yes" | "loose" | "tight";

export function holeTakes(
  diameter: number,
  callouts: readonly HoleCallout[],
  size: FastenerSize,
  catalog: FastenerCatalog,
): HoleTakes {
  if (fitOfHole(diameter, callouts, catalog)?.size === size) return "yes";
  const row = catalog.holes.find((h) => h.size === size);
  if (row === undefined) return "yes";
  if (diameter < row.nominal_diameter_mm - DIAMETER_TOL_MM) return "tight";
  return diameter > row.clearance_coarse_mm + DIAMETER_TOL_MM ? "loose" : "yes";
}

/** A rim a fastener seats on, and the part it belongs to. */
export interface SeatSide {
  instanceId: string;
  rim: Rim;
}

/** The parts a hole runs through, measured from the seat. */
export interface Stack {
  /** From the seat to where a nut would bear: the far face of the last part
   * clamped, or the floor of a counterbore in it (mm). */
  grip: number;
  /** The hole comes out the far side of the last part. */
  through: boolean;
  /** Where the screw's own thread starts, when a part in line is tapped. */
  thread: { start: number; depth: number; through: boolean } | null;
  /** Where a nut seats; null when the hole is blind or tapped. */
  far: SeatSide | null;
}

interface Bore {
  part: StackPart;
  /** The rim on the far face, when it comes out there. */
  out: Rim | null;
  start: number;
  end: number;
  diameter: number;
  through: boolean;
  callouts: readonly HoleCallout[];
}

function boreOf(part: StackPart, seat: Vector3, inward: Vector3): Bore | null {
  const { position: t, orientation: q } = part.placement;
  const turn = new Quaternion(q.x, q.y, q.z, q.w).normalize();
  let start = Infinity;
  let end = -Infinity;
  let diameter = Infinity;
  let out: Rim | null = null;
  for (const rim of part.rims) {
    const axis = rim.axis.clone().applyQuaternion(turn);
    if (Math.abs(axis.dot(inward)) < PARALLEL_COS) continue;
    const offset = rim.centre.clone().applyQuaternion(turn).add(vec(t));
    offset.sub(seat);
    const depth = offset.dot(inward);
    if (offset.addScaledVector(inward, -depth).length() > ON_TOL_MM) continue;
    if (depth < -ON_TOL_MM) continue;
    start = Math.min(start, depth);
    diameter = Math.min(diameter, rim.diameter);
    if (depth > end + ON_TOL_MM) {
      end = depth;
      out = null;
    }
    if (depth >= end - ON_TOL_MM && rim.onFace && axis.dot(inward) > 0) {
      out = rim;
    }
  }
  return end <= ON_TOL_MM
    ? null
    : {
        part,
        out,
        start,
        end,
        diameter,
        through: out !== null,
        callouts: part.callouts,
      };
}

/**
 * Follow the picked hole through the parts in line with it, for a fastener of
 * `size`: until the stack ends, a gap opens, or a part is tapped for it.
 */
export function readStack(
  parts: readonly StackPart[],
  pickedId: string,
  rim: Rim,
  size: FastenerSize,
  catalog: FastenerCatalog,
): Stack | null {
  const picked = parts.find((part) => part.id === pickedId);
  if (picked === undefined || !rim.onFace) return null;
  const { position: t, orientation: q } = picked.placement;
  const turn = new Quaternion(q.x, q.y, q.z, q.w).normalize();
  const seat = rim.centre.clone().applyQuaternion(turn).add(vec(t));
  const inward = rim.axis.clone().applyQuaternion(turn).negate();
  const bores = parts
    .flatMap((part) => {
      if (part.isScrew) return [];
      const bore = boreOf(part, seat, inward);
      if (bore === null) return [];
      return [part.id === pickedId ? { ...bore, start: 0 } : bore];
    })
    .sort((a, b) => a.start - b.start || a.end - b.end);
  if (bores.length === 0) return null;
  let grip = 0;
  let last: Bore | null = null;
  for (const bore of bores) {
    if (bore.start > grip + CLAMPED_GAP_MM) break;
    const fit = fitOfHole(bore.diameter, bore.callouts, catalog);
    if (fit?.kind === "tapped" && fit.size === size) {
      return {
        grip: Math.max(grip, bore.end),
        through: bore.through,
        thread: {
          start: bore.start,
          depth: bore.end - bore.start,
          through: bore.through,
        },
        far: null,
      };
    }
    if (bore.end > grip) {
      grip = bore.end;
      last = bore;
    }
  }
  if (last === null || grip <= ON_TOL_MM) return null;
  const { part, out } = last;
  if (out === null) return { grip, through: false, thread: null, far: null };
  // A counterbore on the far side takes the nut down onto its floor.
  const nutSeat =
    seatRim(
      part.rims,
      out.index,
      (d) => fitOfHole(d, part.callouts, catalog) !== null,
    ) ?? out;
  const recess = out.centre.clone().sub(nutSeat.centre).dot(out.axis);
  return {
    grip: grip - recess,
    through: true,
    thread: null,
    far: { instanceId: part.id, rim: nutSeat },
  };
}

const sizeRow = (
  catalog: FastenerCatalog,
  kind: FastenerKind,
  size: FastenerSize,
) =>
  catalog.types
    .find((type) => type.kind === kind)
    ?.sizes.find((row) => row.size === size);

export function lengthsOf(
  catalog: FastenerCatalog,
  kind: FastenerKind,
  size: FastenerSize,
): readonly number[] {
  return sizeRow(catalog, kind, size)?.lengths_mm ?? [];
}

const heightOf = (
  catalog: FastenerCatalog,
  kind: FastenerKind,
  size: FastenerSize,
): number => sizeRow(catalog, kind, size)?.height_mm ?? 0;

/** What a stack adds to the length: washers, and whether a nut is on it. */
export interface StackHeights {
  /** Under the head (mm). */
  head: number;
  /** Under the nut (mm). */
  far: number;
  nut: boolean;
}

const BARE: StackHeights = { head: 0, far: 0, nut: false };

/** The lengths that do: at least `reach`, and at most `limit`. */
export interface LengthNeeded {
  reach: number;
  limit: number;
}

/**
 * How long a screw must be under its head.
 *
 * Into a thread: at least one diameter of engagement (steel in steel), and
 * short of the bottom of a blind hole. Through: past the washers, the parts
 * and a nut by one full pitch, so the nut is on full threads (without a nut in
 * the stack, room is left for one). A blind clearance hole: to its floor.
 */
export function lengthNeeded(
  size: FastenerSize,
  stack: Stack,
  catalog: FastenerCatalog,
  heights: StackHeights = BARE,
): LengthNeeded | null {
  const hole = catalog.holes.find((h) => h.size === size);
  if (hole === undefined) return null;
  const { nominal_diameter_mm: d, pitch_mm: pitch } = hole;
  if (stack.thread !== null) {
    const { start, depth, through } = stack.thread;
    const reach = through && depth <= d ? start + depth + 2 * pitch : start + d;
    const bottom = through ? Infinity : heights.head + start + depth;
    return { reach: heights.head + reach, limit: bottom };
  }
  const clamped = heights.head + stack.grip;
  if (!stack.through) return { reach: clamped, limit: clamped };
  return {
    reach: clamped + heights.far + heightOf(catalog, "hex_nut", size) + pitch,
    limit: Infinity,
  };
}

/**
 * The length to start from, always one the standard lists, or null for a nut
 * or washer: the shortest that reaches ({@link lengthNeeded}), else the longest
 * that does not bottom out. Unknown stack: at least three diameters.
 */
export function defaultLength(
  lengths: readonly number[],
  size: FastenerSize,
  stack: Stack | null,
  catalog: FastenerCatalog,
  heights: StackHeights = BARE,
): number | null {
  const longest = lengths[lengths.length - 1];
  const shortest = lengths[0];
  const hole = catalog.holes.find((h) => h.size === size);
  if (longest === undefined || shortest === undefined || hole === undefined) {
    return null;
  }
  const { reach, limit } = (stack === null
    ? null
    : lengthNeeded(size, stack, catalog, heights)) ?? {
    reach: 3 * hole.nominal_diameter_mm,
    limit: Infinity,
  };
  const next = lengths.find((n) => n >= reach - ON_TOL_MM) ?? longest;
  if (next <= limit + ON_TOL_MM) return next;
  return [...lengths].reverse().find((n) => n <= limit + ON_TOL_MM) ?? shortest;
}

/** What goes on the far side of the hole. */
export type FarStack = "none" | "nut" | "washer_nut";

/** The dialog's choices; null size or length means "as the hole says". */
export interface FastenerForm {
  /** Null: the head the hole is shaped for. */
  kind: FastenerKind | null;
  size: FastenerSize | null;
  length: number | null;
  /** Head on the other side of the face; with a nut, the two change places. */
  flip: boolean;
  /** A washer under the head. */
  headWasher: boolean;
  far: FarStack;
  /** Repeat it at every hole like the picked one on its face. */
  everyHole: boolean;
}

export const NEW_FASTENER: FastenerForm = {
  kind: null,
  size: null,
  length: null,
  flip: false,
  headWasher: false,
  far: "none",
  everyHole: false,
};

/** What goes in a hole that says nothing: also what a counterbore is for. */
const DEFAULT_KIND: FastenerKind = "socket_head_cap_screw";
/** Size when neither the user nor a hole has said one. */
const FALLBACK_SIZE: FastenerSize = "m6";

/** One picked hole, read. */
export interface HoleReading {
  hole: PickedHole;
  /** Where the fastener seats (a counterbore's floor for its top rim). */
  seat: Rim;
  /** The hole itself, past any countersink or chamfer (mm). */
  bore: number;
  fit: HoleFit | null;
  takes: HoleTakes;
  /** The parts it runs through, from its own rim; null when unreadable. */
  stack: Stack | null;
}

/** A hole like the picked one whose parts are not: what is chosen for the
 * picked hole does not suit it. */
export interface UnevenHole {
  instanceId: string;
  /** Its centre, in its part's own frame. */
  centre: Vector3;
}

/** One hole to fill: where the head side seats, and the nut side. */
export interface PlannedSeat {
  near: SeatSide;
  far: SeatSide | null;
}

/** One fastener of what goes in each hole. */
export interface PlannedMember {
  role: FastenerRole;
  spec: FastenerSpec;
  /** How far it stands off its plate (mm): the washer under it, or a
   * countersunk head's ({@link memberOffset}). */
  offset: number;
}

export interface FastenerPlan {
  spec: FastenerSpec;
  /** The washers and nut with it, or null for the fastener alone. */
  withStack: FastenerStack | null;
  /** What goes in each hole, the picked type first. */
  members: PlannedMember[];
  /** A nut was asked for and has nowhere to go, or no need to be there. */
  noNut: "tapped" | "blind" | null;
  /** Nothing said a size: the holes are not a library size, or none is picked. */
  sizeGuessed: boolean;
  lengths: readonly number[];
  readings: HoleReading[];
  /** A countersunk head's own diameter (mm); null for any other. */
  countersunk: number | null;
  /** What does not fit in the hole's recess, each said once. */
  misfits: readonly Misfit[];
  /** The holes to fill, without those another one's pattern reaches. */
  seats: PlannedSeat[];
  /** Holes every-hole would fill that run through different parts. */
  uneven: readonly UnevenHole[];
  /** The joints seat the fastener on the other side of the rim's plane. */
  flip: boolean;
  /** The stack that needs the longest screw, for the length note. */
  stack: Stack | null;
  /** The length that stack needs, null while it is unknown. */
  needed: LengthNeeded | null;
  /** Thread standing past the nut (mm), when there is one. */
  proud: number | null;
}

/** How far one member stands off the plate it is jointed to (mm). */
export const memberOffset = (
  plan: Pick<FastenerPlan, "countersunk">,
  member: PlannedMember,
  seat: PlannedSeat,
): number =>
  member.role === "screw" && plan.countersunk !== null
    ? countersunkStandOff(plan.countersunk, seat.near.rim.diameter)
    : member.offset;

/** The members of a stack, in the order the server inserts them. */
export function stackMembers(
  spec: FastenerSpec,
  stack: FastenerStack | null,
  catalog: FastenerCatalog,
): PlannedMember[] {
  const { size } = spec;
  const washer = heightOf(catalog, "plain_washer", size);
  const washerSpec: FastenerSpec = { kind: "plain_washer", size };
  const members: PlannedMember[] = [
    { role: "screw", spec, offset: stack?.head_washer ? washer : 0 },
  ];
  if (stack?.head_washer) {
    members.push({ role: "head_washer", spec: washerSpec, offset: 0 });
  }
  if (stack?.nut_washer) {
    members.push({ role: "nut_washer", spec: washerSpec, offset: 0 });
  }
  if (stack?.nut) {
    members.push({
      role: "nut",
      spec: { kind: "hex_nut", size },
      offset: stack.nut_washer ? washer : 0,
    });
  }
  return members;
}

/** Two rims of one part that a hole-driven pattern reads as one set. */
const sameSet = (a: SeatSide, b: SeatSide) =>
  a.instanceId === b.instanceId &&
  a.rim.onFace &&
  Math.abs(a.rim.diameter - b.rim.diameter) <= DIAMETER_TOL_MM &&
  a.rim.axis.dot(b.rim.axis) > PARALLEL_COS &&
  Math.abs(a.rim.centre.clone().sub(b.rim.centre).dot(a.rim.axis)) < ON_TOL_MM;

/** Whether one screw and one nut position do for both holes. */
const sameStack = (a: Stack | null, b: Stack | null) =>
  a === null || b === null
    ? a === b
    : Math.abs(a.grip - b.grip) <= CLAMPED_GAP_MM &&
      a.through === b.through &&
      (a.far === null) === (b.far === null) &&
      (a.thread === null) === (b.thread === null) &&
      Math.abs((a.thread?.start ?? 0) - (b.thread?.start ?? 0)) <=
        CLAMPED_GAP_MM &&
      Math.abs((a.thread?.depth ?? 0) - (b.thread?.depth ?? 0)) <=
        CLAMPED_GAP_MM;

/** The holes a pattern from `near` also fills whose stack differs from its. */
function unevenHoles(
  parts: readonly StackPart[],
  near: SeatSide,
  flip: boolean,
  size: FastenerSize,
  catalog: FastenerCatalog,
): UnevenHole[] {
  const { instanceId } = near;
  const read = (rim: Rim) =>
    readStack(
      parts,
      instanceId,
      flip ? { ...rim, axis: rim.axis.clone().negate() } : rim,
      size,
      catalog,
    );
  const own = read(near.rim);
  return (parts.find((part) => part.id === instanceId)?.rims ?? []).flatMap(
    (rim) =>
      rim.index !== near.rim.index &&
      sameSet(near, { instanceId, rim }) &&
      !sameStack(own, read(rim))
        ? [{ instanceId, centre: rim.centre }]
        : [],
  );
}

/** The fastener the dialog describes, its defaults filled in from the holes. */
export function planFastener(
  form: FastenerForm,
  holes: readonly PickedHole[],
  parts: readonly StackPart[],
  catalog: FastenerCatalog,
): FastenerPlan {
  const found = holes.flatMap((hole) => {
    const part = parts.find((p) => p.id === hole.instanceId);
    if (part === undefined) return [];
    const seat = seatRim(
      part.rims,
      hole.index,
      (d) => fitOfHole(d, part.callouts, catalog) !== null,
    );
    if (seat === null) return [];
    const bore = boreDiameter(part.rims, seat);
    const fit = fitOfHole(bore, part.callouts, catalog);
    return [{ hole, part, seat, bore, fit, callouts: part.callouts }];
  });
  const suggested = found.find((f) => f.fit !== null)?.fit?.size ?? null;
  const size = form.size ?? suggested ?? FALLBACK_SIZE;
  const kind =
    form.kind ??
    (found.length > 0 &&
    found.every((f) => suitsCountersunk(f.part.rims, f.seat, size, catalog))
      ? "countersunk_screw"
      : DEFAULT_KIND);
  const lengths = lengthsOf(catalog, kind, size);
  const isScrew = lengths.length > 0;
  const countersunk =
    catalog.types.find((t) => t.kind === kind)?.countersunk_angle_deg != null
      ? (sizeRow(catalog, kind, size)?.width_mm ?? null)
      : null;
  // A countersunk head bears on its cone, so no washer goes under it.
  const headWasher = form.headWasher && countersunk === null;
  const read = (f: (typeof found)[number], turned: boolean) => {
    const rim = turned
      ? { ...f.seat, axis: f.seat.axis.clone().negate() }
      : f.seat;
    return readStack(parts, f.hole.instanceId, rim, size, catalog);
  };
  // Several placed ones may face different ways: each turns from its own.
  const turns = found.map(
    (f) => form.flip !== (f.hole.placed?.turned ?? false),
  );

  // With a nut there are two sides, so flipping swaps them; without one it
  // turns the fastener over where it is.
  const wantsNut = isScrew && form.far !== "none";
  const straight = found.map((f) => read(f, false));
  const nut =
    wantsNut &&
    found.every(
      ({ hole }, i) => straight[i]?.far != null || hole.placed?.nut === true,
    );
  const flip = form.flip && !nut;
  // A nut that stays in a hole we cannot follow says nothing about the length.
  const stacks = found.map((f, i) => {
    if (!nut) return turns[i] ? read(f, true) : (straight[i] ?? null);
    return straight[i]?.far != null ? (straight[i] ?? null) : null;
  });
  const withStack: FastenerStack | null =
    isScrew && (headWasher || nut)
      ? {
          head_washer: headWasher,
          nut,
          nut_washer: nut && form.far === "washer_nut",
        }
      : null;

  // One size for the whole pick, so the stack that needs the longest decides.
  const washer = heightOf(catalog, "plain_washer", size);
  const all = found.map(({ hole, seat }, i): PlannedSeat => {
    const near = { instanceId: hole.instanceId, rim: seat };
    const far = nut ? (stacks[i]?.far ?? null) : null;
    return turns[i] && far !== null ? { near: far, far: near } : { near, far };
  });
  const heightsAt = (seat: PlannedSeat | undefined): StackHeights => ({
    head:
      countersunk !== null && seat !== undefined
        ? countersunkStandOff(countersunk, seat.near.rim.diameter)
        : withStack?.head_washer
          ? washer
          : 0,
    far: withStack?.nut_washer ? washer : 0,
    nut,
  });
  const start = Math.max(
    stacks.findIndex((stack) => stack !== null),
    0,
  );
  let deciding: Stack | null = stacks[start] ?? null;
  let heights = heightsAt(all[start]);
  let automatic = defaultLength(lengths, size, deciding, catalog, heights);
  for (const [i, stack] of stacks.entries()) {
    if (stack === null) continue;
    const own = heightsAt(all[i]);
    const n = defaultLength(lengths, size, stack, catalog, own);
    if (n !== null && (automatic === null || n > automatic)) {
      automatic = n;
      deciding = stack;
      heights = own;
    }
  }
  const length =
    form.length !== null && lengths.includes(form.length)
      ? form.length
      : automatic;
  const spec: FastenerSpec = {
    kind,
    size,
    ...(length === null ? {} : { length_mm: length }),
  };
  const members = stackMembers(spec, withStack, catalog).map((member) =>
    member.role === "screw" ? { ...member, offset: heights.head } : member,
  );
  const seats = form.everyHole
    ? all.filter(
        (seat, i) =>
          !all.slice(0, i).some((prev) => sameSet(prev.near, seat.near)),
      )
    : all;
  return {
    spec,
    withStack,
    members,
    countersunk,
    misfits: misfitsOf(members, all, parts, catalog),
    noNut:
      !wantsNut || nut
        ? null
        : straight.some((s) => s?.thread != null)
          ? "tapped"
          : "blind",
    sizeGuessed: form.size === null && suggested === null,
    lengths,
    readings: found.map(({ hole, seat, bore, fit, callouts }, i) => ({
      hole,
      seat,
      bore,
      fit,
      takes: holeTakes(bore, callouts, size, catalog),
      stack: straight[i] ?? null,
    })),
    seats,
    uneven:
      form.everyHole && isScrew
        ? seats.flatMap(({ near }) =>
            unevenHoles(parts, near, flip, size, catalog),
          )
        : [],
    flip,
    stack: deciding,
    needed:
      deciding === null || lengths.length === 0
        ? null
        : lengthNeeded(size, deciding, catalog, heights),
    proud:
      !nut || deciding === null || length === null
        ? null
        : length -
          heights.head -
          deciding.grip -
          heights.far -
          heightOf(catalog, "hex_nut", size),
  };
}
