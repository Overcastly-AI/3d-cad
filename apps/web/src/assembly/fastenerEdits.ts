/**
 * Change a placed fastener in place, the pure half (FASTENER-RESIZE, RESEARCH
 * §38): what is placed now, which hole it is in, which others are identical,
 * and the edit to send. The server applies the edit, for the preview too.
 */
import { Quaternion, Vector3 } from "three";

import type { InstanceResponse, MateResponse } from "../api/assemblies";
import type {
  FastenerEditBody,
  FastenerRole,
  FastenerSpec,
} from "../api/fasteners";
import type { FeatureTreeResponse } from "../api/parts";
import { seatOrigin } from "./fastenerPreview";
import type {
  FastenerForm,
  FastenerPlan,
  PickedHole,
  StackPart,
} from "./fasteners";
import { stackOf } from "./fastenerStacks";

/** Farther than this from every rim, a fastener is in no hole we can read. */
const SEATED_MM = 0.05;

/** A fastener as placed: the screw of a stack, or one on its own. */
export interface PlacedFastener {
  instanceId: string;
  spec: FastenerSpec;
  roles: ReadonlySet<FastenerRole>;
  /** Every instance of its stack, itself first. */
  members: readonly string[];
  /** The rigid joint that seats it, when it is seated in a hole. */
  seat: {
    plateId: string;
    flip: boolean;
    quarterTurns: number;
    offset: number;
  } | null;
}

/** The fastener `instanceId` is, or is part of; null for any other part. */
export function placedFastener(
  instanceId: string,
  instances: readonly InstanceResponse[],
  mates: readonly MateResponse[],
  trees: ReadonlyMap<string, Pick<FeatureTreeResponse, "fastener">> | undefined,
): PlacedFastener | null {
  const stack = stackOf(mates, instanceId);
  const lead =
    stack.find((row) => row.role === "screw")?.instanceId ?? instanceId;
  const row = instances.find((i) => i.id === lead);
  const spec = trees?.get(row?.ref_document_id ?? "")?.fastener?.spec;
  if (row === undefined || spec === undefined) return null;
  const joint = mates.flatMap(({ mate }) =>
    mate.type === "joint" &&
    mate.motion === "rigid" &&
    mate.b.instance_id === lead &&
    mate.a.kind === "circle_centre" &&
    mate.b.kind === "circle_centre"
      ? [mate]
      : [],
  )[0];
  return {
    instanceId: lead,
    spec,
    roles: new Set(stack.length > 0 ? stack.map((r) => r.role) : ["screw"]),
    members: [
      lead,
      ...stack.map((r) => r.instanceId).filter((id) => id !== lead),
    ],
    seat:
      joint === undefined
        ? null
        : {
            plateId: joint.a.instance_id,
            flip: joint.a.flip ?? false,
            quarterTurns: joint.a.quarter_turns ?? 0,
            offset: joint.offset_mm ?? 0,
          },
  };
}

const sameSpec = (a: FastenerSpec, b: FastenerSpec) =>
  a.kind === b.kind &&
  a.size === b.size &&
  (a.length_mm ?? null) === (b.length_mm ?? null);

/** Every fastener like `one`, with the same washers and nut; `one` first. */
export function identicalFasteners(
  one: PlacedFastener,
  instances: readonly InstanceResponse[],
  mates: readonly MateResponse[],
  trees: ReadonlyMap<string, Pick<FeatureTreeResponse, "fastener">> | undefined,
): PlacedFastener[] {
  const others = instances.flatMap((row) => {
    const other = placedFastener(row.id, instances, mates, trees);
    return other !== null &&
      other.instanceId === row.id &&
      other.instanceId !== one.instanceId &&
      sameSpec(other.spec, one.spec) &&
      other.roles.size === one.roles.size &&
      [...other.roles].every((role) => one.roles.has(role))
      ? [other]
      : [];
  });
  return [one, ...others];
}

/** The dialog as the fastener is now: every choice explicit. */
export function formOf(placed: PlacedFastener): FastenerForm {
  const { spec, roles, seat } = placed;
  return {
    kind: spec.kind,
    size: spec.size,
    length: spec.length_mm ?? null,
    flip: seat?.flip ?? false,
    headWasher: roles.has("head_washer"),
    far: !roles.has("nut")
      ? "none"
      : roles.has("nut_washer")
        ? "washer_nut"
        : "nut",
    everyHole: false,
  };
}

/**
 * The rim a placed fastener sits on: the plate's rim centred where its seat
 * is. Read from where it is drawn, so a plate that has changed since needs no
 * stored signature to match.
 */
export function holeUnder(
  placed: PlacedFastener,
  parts: readonly StackPart[],
): PickedHole | null {
  const { seat } = placed;
  const own = parts.find((part) => part.id === placed.instanceId);
  const plate = parts.find((part) => part.id === seat?.plateId);
  if (seat === null || own === undefined || plate === undefined) return null;
  const turn = ({ x, y, z, w }: StackPart["placement"]["orientation"]) =>
    new Quaternion(x, y, z, w).normalize();
  const { position: p, orientation: q } = own.placement;
  const axis = new Vector3(0, 0, 1).applyQuaternion(turn(q));
  const at = new Vector3(p.x, p.y, p.z).addScaledVector(axis, -seat.offset);
  const { position: t, orientation: r } = plate.placement;
  const world = turn(r);
  let best: PickedHole | null = null;
  let nearest = SEATED_MM;
  let narrowest = Infinity;
  for (const rim of plate.rims) {
    const away = rim.centre
      .clone()
      .applyQuaternion(world)
      .add(new Vector3(t.x, t.y, t.z))
      .distanceTo(at);
    if (away > nearest + 1e-6) continue;
    // Two rims round one point: the hole is the narrower.
    if (away > nearest - 1e-6 && rim.diameter >= narrowest) continue;
    nearest = away;
    narrowest = rim.diameter;
    best = {
      instanceId: plate.id,
      index: rim.index,
      signature: rim.signature,
    };
  }
  return best;
}

/** The parts without what is being edited, so a stack never clamps itself. */
export function partsWithout(
  parts: readonly StackPart[],
  placed: readonly PlacedFastener[],
  seedOf: (id: string) => string | undefined,
): StackPart[] {
  const own = new Set(placed.flatMap((row) => row.members));
  return parts.filter(
    (part) => !own.has(part.id) && !own.has(seedOf(part.id) ?? ""),
  );
}

/** At most this many change in one edit (`MAX_FASTENER_HOLES` on the wire). */
const MAX_TARGETS = 100;

/** The holes `placed` sit in as the plan reads them (null: unreadable), each
 * knowing which way its own fastener faces next to the first. */
export function placedHoles(
  placed: readonly PlacedFastener[],
  parts: readonly StackPart[],
): (PickedHole | null)[] {
  const lead = placed[0]?.seat?.flip ?? false;
  return placed.map((row) => {
    const hole = holeUnder(row, parts);
    if (hole === null) return null;
    const nut = row.roles.has("nut");
    // With a nut the sides are where the two are, not a flip: only turning
    // the dialog's own over moves them.
    const turned = nut ? lead : lead !== (row.seat?.flip ?? false);
    return { ...hole, placed: { turned, nut } };
  });
}

/** Why this change cannot be made to every one of `placed`, naming the first
 * in the way; null when it can. */
export function editProblem(
  placed: readonly PlacedFastener[],
  holes: readonly (PickedHole | null)[],
  plan: FastenerPlan,
  form: FastenerForm,
  nameOf: (instanceId: string) => string,
): string | null {
  if (placed.length > MAX_TARGETS) {
    return `At most ${MAX_TARGETS} fasteners can change at once, and ${placed.length} are like this one.`;
  }
  const several = placed.length > 1;
  const turn = form.flip !== (placed[0]?.seat?.flip ?? false);
  const isScrew = plan.lengths.length > 0;
  const fromParts = isScrew && form.length === null;
  for (const [i, row] of placed.entries()) {
    const name = nameOf(row.instanceId);
    const hole = holes[i] ?? null;
    if (hole === null) {
      if (turn) {
        return `The hole ${name} is in cannot be read, so it cannot be flipped.`;
      }
      if (several && fromParts) {
        return `The hole ${name} is in cannot be read, so choose a length.`;
      }
      continue;
    }
    if (!isScrew || form.far === "none") continue;
    const reading = plan.readings.find((r) => r.hole === hole);
    if (reading?.stack?.far != null) continue;
    const where = `${name} in ${nameOf(hole.instanceId)}`;
    if (!row.roles.has("nut")) {
      // On its own the dialog says so and leaves the nut out.
      if (!several) continue;
      return `The hole of ${where} does not come out, so it has no place for a nut. Change that one by itself.`;
    }
    if (turn) {
      return `The far side of the hole of ${where} cannot be read, so it cannot be flipped.`;
    }
    if (fromParts) {
      return `The far side of the hole of ${where} cannot be read, so choose a length.`;
    }
  }
  return null;
}

/** What to send: `holes[i]` is the hole `placed[i]` sits in, null if unread.
 * `turn` puts each on the other side from where it is now. */
export function editBody(
  placed: readonly PlacedFastener[],
  holes: readonly (PickedHole | null)[],
  plan: FastenerPlan,
  turn: boolean,
): Omit<FastenerEditBody, "expected_version"> {
  const nutted = plan.withStack?.nut === true;
  return {
    fastener: plan.spec,
    stack: plan.withStack,
    targets: placed.map((row, i) => {
      const at = plan.readings.findIndex((r) => r.hole === holes[i]);
      const seat = plan.seats[at];
      if (seat === undefined || row.seat === null) {
        return { instance_id: row.instanceId, origin: null, far: null };
      }
      const had = row.roles.has("nut");
      const flip = row.seat.flip !== turn;
      const swapped = nutted && seat.far !== null && (had ? turn : flip);
      return {
        instance_id: row.instanceId,
        // The rim as it is now: a countersink made wider since seats the head
        // lower, and the server knows only the rim it stored.
        origin: swapped
          ? seatOrigin(seat.near, false)
          : {
              ...seatOrigin(seat.near, flip),
              quarter_turns: row.seat.quarterTurns,
            },
        // A nut already there keeps its own seat unless the two change sides.
        far:
          nutted && seat.far !== null && (!had || turn)
            ? seatOrigin(seat.far, false)
            : null,
      };
    }),
  };
}
