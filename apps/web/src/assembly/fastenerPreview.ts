/**
 * The insert fastener preview's request: the assembly as it stands, plus one
 * unstored fastener per picked hole, each on the same rigid joint the insert
 * writes, so the server's own solve places them. Pure.
 */
import type {
  EvaluateAssemblyRequest,
  EvaluatedInstance,
  JointMate,
} from "../api/assemblies";
import type { FastenerPreview } from "../api/fasteners";
import type { HoleReading } from "./fasteners";
import type { JointOrigin } from "./joints";

const hex = (n: number) => n.toString(16).padStart(4, "0");
/** Ids of the previewed fasteners and joints; never stored. */
export const previewFastenerId = (i: number) =>
  `00000000-0000-4000-8000-0000fa57${hex(i)}`;
export const previewJointId = (i: number) =>
  `00000000-0000-4000-8000-0000fa58${hex(i)}`;

/** The hole's side of the joint: its rim, the head on the side it opens to. */
export function holeOrigin(reading: HoleReading, flip: boolean): JointOrigin {
  return {
    instance_id: reading.hole.instanceId,
    kind: "circle_centre",
    signature: reading.seat.signature,
    at: null,
    flip,
    quarter_turns: 0,
  };
}

export function fastenerPreviewRequest(
  base: EvaluateAssemblyRequest,
  preview: FastenerPreview,
  readings: readonly HoleReading[],
  flip: boolean,
): EvaluateAssemblyRequest {
  const mates = base.mates ?? [];
  const next = mates.reduce((max, m) => Math.max(max, m.order_index), 0) + 1;
  return {
    ...base,
    instances: [
      ...base.instances,
      ...readings.map((_, i): EvaluatedInstance => ({
        ...preview.instance,
        instance_id: previewFastenerId(i),
      })),
    ],
    mates: [
      ...mates,
      ...readings.map((reading, i) => ({
        mate_id: previewJointId(i),
        order_index: next + i,
        mate: {
          type: "joint",
          motion: "rigid",
          a: holeOrigin(reading, flip),
          b: { ...preview.seat, instance_id: previewFastenerId(i) },
          offset_mm: 0,
          angle_deg: 0,
        } satisfies JointMate,
      })),
    ],
  };
}
