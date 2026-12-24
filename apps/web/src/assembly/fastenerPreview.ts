/**
 * The insert fastener preview's request: the assembly as it stands, plus the
 * unstored fasteners of every hole to fill, each on the same rigid joint the
 * insert writes, and the same hole-driven patterns, so the server's own solve
 * places them. Pure.
 */
import type {
  EvaluateAssemblyRequest,
  EvaluatedInstance,
  JointMate,
} from "../api/assemblies";
import type { FastenerPreview, FastenerRole } from "../api/fasteners";
import {
  type FastenerPlan,
  memberOffset,
  type PlannedMember,
  type SeatSide,
} from "./fasteners";
import type { JointOrigin } from "./joints";

const hex = (n: number) => n.toString(16).padStart(4, "0");
/** Ids of the previewed fasteners, joints and patterns; never stored. */
export const previewFastenerId = (i: number) =>
  `00000000-0000-4000-8000-0000fa57${hex(i)}`;
export const previewJointId = (i: number) =>
  `00000000-0000-4000-8000-0000fa58${hex(i)}`;
export const previewPatternId = (i: number) =>
  `00000000-0000-4000-8000-0000fa59${hex(i)}`;

/** The hole's side of a joint: its rim, the fastener on the side it opens to. */
export function seatOrigin(side: SeatSide, flip: boolean): JointOrigin {
  return {
    instance_id: side.instanceId,
    kind: "circle_centre",
    signature: side.rim.signature,
    at: null,
    flip,
    quarter_turns: 0,
  };
}

const FAR_ROLES: ReadonlySet<FastenerRole> = new Set(["nut", "nut_washer"]);

/** One previewed fastener: which hole it is for, and what it is there. */
export interface PreviewedMember {
  id: string;
  jointId: string;
  seatIndex: number;
  member: PlannedMember;
  /** How far it stands off the plate it is jointed to (mm). */
  offset: number;
  origin: JointOrigin;
}

export type PreviewedPlan = Pick<
  FastenerPlan,
  "seats" | "members" | "flip" | "countersunk"
>;

/** Every fastener the insert would add, hole by hole. */
export function previewMembers(plan: PreviewedPlan): PreviewedMember[] {
  return plan.seats.flatMap((seat, s) =>
    plan.members.flatMap((member, m): PreviewedMember[] => {
      const side = FAR_ROLES.has(member.role) ? seat.far : seat.near;
      if (side === null) return [];
      const i = s * plan.members.length + m;
      return [
        {
          id: previewFastenerId(i),
          jointId: previewJointId(i),
          seatIndex: s,
          member,
          offset: memberOffset(plan, member, seat),
          origin: seatOrigin(side, plan.flip),
        },
      ];
    }),
  );
}

export function fastenerPreviewRequest(
  base: EvaluateAssemblyRequest,
  previews: ReadonlyMap<FastenerRole, FastenerPreview>,
  plan: PreviewedPlan,
  everyHole: boolean,
): EvaluateAssemblyRequest {
  const mates = base.mates ?? [];
  const patterns = base.patterns ?? [];
  const nextMate =
    mates.reduce((max, m) => Math.max(max, m.order_index), 0) + 1;
  const nextPattern =
    patterns.reduce((max, p) => Math.max(max, p.order_index), 0) + 1;
  const members = previewMembers(plan).flatMap((row) => {
    const preview = previews.get(row.member.role);
    return preview === undefined ? [] : [{ ...row, preview }];
  });
  return {
    ...base,
    instances: [
      ...base.instances,
      ...members.map(({ id, preview }): EvaluatedInstance => ({
        ...preview.instance,
        instance_id: id,
      })),
    ],
    mates: [
      ...mates,
      ...members.map(({ id, jointId, origin, offset, preview }, i) => ({
        mate_id: jointId,
        order_index: nextMate + i,
        mate: {
          type: "joint",
          motion: "rigid",
          a: origin,
          b: { ...preview.seat, instance_id: id },
          offset_mm: offset,
          angle_deg: 0,
        } satisfies JointMate,
      })),
    ],
    ...(everyHole
      ? {
          patterns: [
            ...patterns,
            ...plan.seats.map((seat, s) => ({
              pattern_id: previewPatternId(s),
              order_index: nextPattern + s,
              pattern: {
                type: "hole" as const,
                seed_instance_ids: members
                  .filter((row) => row.seatIndex === s)
                  .map((row) => row.id),
                seed_hole: {
                  instance_id: seat.near.instanceId,
                  signature: seat.near.rim.signature,
                },
                also_on: [],
              },
            })),
          ],
        }
      : {}),
  };
}
