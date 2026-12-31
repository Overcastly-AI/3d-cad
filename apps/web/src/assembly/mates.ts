/**
 * Pure builders from collected picks → the discriminated `Mate` union the
 * gateway `MateCreate` carries. Kept out of the store + components so the
 * mate-shape logic unit-tests without a DOM. Every shape is from the generated
 * client (CLAUDE.md DRY rule); this only assembles refs the pick UI already
 * produced (the SAME signatures sketch-on-face / edge-pick emit).
 */
import { type NumberFormat, formatLength, type LengthUnit } from "@loft/design";

import type { Mate } from "../api/assemblies";
import { isJoint, jointDetail, jointLabels } from "./joints";
import type { MatePick, MateTool } from "./mateStore";

/** A short human label for a mate kind — the tree + readout share it. */
export function mateToolLabel(tool: MateTool): string {
  switch (tool) {
    case "joint":
      return "Joint";
    case "coincident":
      return "Coincident";
    case "concentric":
      return "Concentric";
    case "lock":
      return "Lock";
    case "distance":
      return "Distance";
    case "angle":
      return "Angle";
  }
}

/**
 * Parse a user-typed parametric value (distance mm / angle degrees) → a finite
 * number, or null when the field is empty / not a number. Signed values are
 * valid: distance is a signed gap, angle a signed rotation (schema §2.3).
 */
export function parseMateValue(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/** A human label for a stored mate (the tree row). */
export function mateLabel(mate: Mate): string {
  switch (mate.type) {
    case "coincident":
      return "Coincident";
    case "concentric":
      return "Concentric";
    case "lock":
      return "Lock";
    case "distance":
      return "Distance";
    case "angle":
      return "Angle";
    case "joint":
      return JOINT_MOTION_LABELS[mate.motion];
  }
}

/** A joint's label is its motion ("Revolute"), as Onshape and Fusion name them. */
const JOINT_MOTION_LABELS: Record<
  Extract<Mate, { type: "joint" }>["motion"],
  string
> = {
  rigid: "Rigid",
  revolute: "Revolute",
  slider: "Slider",
  cylindrical: "Cylindrical",
  planar: "Planar",
  ball: "Ball",
};

/**
 * THE MATE'S HANDLE — the tag the tree prints on its row and the ONLY name any
 * other surface may call it by.
 *
 * A component has a name; a mate had nothing, so two Coincident mates
 * between the same pair of instances rendered as two identical rows reading
 * `Coincident · ①1 · ②2`. The solve diagnosis then said "Remove or relax mate
 * 4ae95465-…" and the user was pointed at an object with no visible identity —
 * a dead end with extra steps (MATEUI-1).
 *
 * A joint is J1, J2 and a single relation M1, M2, each counted under its own
 * heading in the tree, in the order the solver takes them. Worked out for
 * display: nothing stores a tag.
 */
export function mateTags(
  mates: readonly { readonly id: string; readonly mate: Mate }[],
): Map<string, string> {
  const counted = { J: 0, M: 0 };
  return new Map(
    mates.map(({ id, mate }) => {
      const letter = isJoint(mate) ? "J" : "M";
      counted[letter] += 1;
      return [id, `${letter}${counted[letter]}`];
    }),
  );
}

/** How a mate is identified everywhere outside its own row. */
export interface MateIdentity {
  /** The handle alone — `J2`. Enough on its own once the name is in context. */
  readonly tag: string;
  /** Handle plus name — `M2 Coincident`, `J1 Revolute 1`. The full, unambiguous form. */
  readonly name: string;
}

/**
 * Every mate's panel-visible identity, keyed by id.
 *
 * ONE derivation, read by the tree (which prints the tag) and by the solve
 * diagnosis (which names the offenders). A second, parallel numbering is how
 * the message and the panel would drift apart again.
 */
export function mateNamesById(
  mates: readonly { readonly id: string; readonly mate: Mate }[],
): Map<string, MateIdentity> {
  const joints = jointLabels(mates);
  const tags = mateTags(mates);
  return new Map(
    mates.map((row) => {
      const tag = tags.get(row.id) ?? "";
      const label = joints.get(row.id) ?? mateLabel(row.mate);
      return [row.id, { tag, name: `${tag} ${label}` }];
    }),
  );
}

/**
 * The value echo for a parametric mate — the gap of a distance mate formatted
 * in the document `unit` (canonical mm → display), or the signed degrees of an
 * angle mate (angles are always degrees). `null` for non-parametric mates.
 */
export function mateDetail(
  mate: Mate,
  unit: LengthUnit,
  places?: NumberFormat,
): string | null {
  if (mate.type === "distance")
    return formatLength(mate.distance_mm, unit, { decimalPlaces: places });
  if (mate.type === "angle") {
    const deg = Object.is(mate.angle_deg, -0) ? 0 : mate.angle_deg;
    return `${deg}°`;
  }
  if (mate.type === "joint") return jointDetail(mate, unit, places);
  return null;
}

/** The two instance ids a mate relates (for tree cross-highlight / cleanup). */
export function mateInstanceIds(mate: Mate): [string, string] {
  switch (mate.type) {
    case "coincident":
    case "distance":
    case "angle":
      return [mate.a.instance_id, mate.b.instance_id];
    case "concentric":
    case "joint":
      return [mate.a.instance_id, mate.b.instance_id];
    case "lock":
      return [mate.a_instance_id, mate.b_instance_id];
  }
}

/**
 * Build the `Mate` from a complete pick pair for `tool`, or null when the pair
 * is incomplete / the wrong kind (a coincident, distance, or angle needs two
 * faces; a concentric two axes; a lock two instances — all on distinct
 * instances, the store's invariant). A parametric mate (distance / angle) also
 * needs its finite numeric `value` (mm / degrees); it is null until the user
 * supplies one. A coincident mates the two faces flush (mating faces touch).
 */
export function buildMate(
  tool: MateTool,
  picks: readonly MatePick[],
  value?: number | null,
): Mate | null {
  // A joint is built by its dialog (`buildJointMate`), never from picks alone.
  if (tool === "joint") return null;
  const [a, b] = picks;
  if (a === undefined || b === undefined) return null;
  if (a.instanceId === b.instanceId) return null;

  if (tool === "coincident") {
    if (a.kind !== "face" || b.kind !== "face") return null;
    return {
      type: "coincident",
      flush: true,
      a: { kind: "face", instance_id: a.instanceId, signature: a.signature },
      b: { kind: "face", instance_id: b.instanceId, signature: b.signature },
    };
  }
  if (tool === "distance") {
    if (a.kind !== "face" || b.kind !== "face") return null;
    if (value == null || !Number.isFinite(value)) return null;
    return {
      type: "distance",
      distance_mm: value,
      a: { kind: "face", instance_id: a.instanceId, signature: a.signature },
      b: { kind: "face", instance_id: b.instanceId, signature: b.signature },
    };
  }
  if (tool === "angle") {
    if (a.kind !== "face" || b.kind !== "face") return null;
    if (value == null || !Number.isFinite(value)) return null;
    return {
      type: "angle",
      angle_deg: value,
      a: { kind: "face", instance_id: a.instanceId, signature: a.signature },
      b: { kind: "face", instance_id: b.instanceId, signature: b.signature },
    };
  }
  if (tool === "concentric") {
    if (a.kind !== "axis" || b.kind !== "axis") return null;
    return {
      type: "concentric",
      a: { kind: "axis", instance_id: a.instanceId, signature: a.signature },
      b: { kind: "axis", instance_id: b.instanceId, signature: b.signature },
    };
  }
  // lock
  if (a.kind !== "instance" || b.kind !== "instance") return null;
  return {
    type: "lock",
    a_instance_id: a.instanceId,
    b_instance_id: b.instanceId,
  };
}
