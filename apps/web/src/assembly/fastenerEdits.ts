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
  seat: { plateId: string; flip: boolean; offset: number } | null;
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

/** What to send: `holes[i]` is the hole `placed[i]` sits in, null if unread. */
export function editBody(
  placed: readonly PlacedFastener[],
  holes: readonly (PickedHole | null)[],
  plan: FastenerPlan,
  flip: boolean,
): Omit<FastenerEditBody, "expected_version"> {
  return {
    fastener: plan.spec,
    stack: plan.withStack,
    targets: placed.map((row, i) => {
      const at = plan.readings.findIndex((r) => r.hole === holes[i]);
      const seat = plan.seats[at];
      const turned = flip !== (row.seat?.flip ?? false);
      return {
        instance_id: row.instanceId,
        // Its own rim, unless it changes sides (a nut has no flipped rim).
        origin:
          seat !== undefined && (turned || (flip && seat.far !== null))
            ? seatOrigin(seat.near, plan.flip)
            : null,
        far:
          seat === undefined || seat.far === null
            ? null
            : seatOrigin(seat.far, false),
      };
    }),
  };
}
