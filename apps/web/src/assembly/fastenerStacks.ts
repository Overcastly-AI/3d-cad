/**
 * Bolted stacks as stored (FASTENER-STACKS): a screw, its washers and nut are
 * separate instances, and the joint that seats each says which stack it is of.
 */
import type { MateResponse } from "../api/assemblies";
import type { FastenerMember } from "../api/fasteners";

/** One member of a stack: its joint, the part it sits on and itself. */
export interface StackRow extends FastenerMember {
  mateId: string;
  instanceId: string;
}

/** The members of the stack `instanceId` belongs to; empty for a lone part. */
export function stackOf(
  mates: readonly Pick<MateResponse, "id" | "mate">[],
  instanceId: string,
): StackRow[] {
  const rows = mates.flatMap(({ id, mate }): StackRow[] =>
    mate.type === "joint" && mate.fastener != null
      ? [{ ...mate.fastener, mateId: id, instanceId: mate.b.instance_id }]
      : [],
  );
  const own = rows.find((row) => row.instanceId === instanceId);
  return own === undefined
    ? []
    : rows.filter((row) => row.stack_id === own.stack_id);
}

/** `ids` with the rest of every stack one of the `added` belongs to: a screw
 * is patterned with its washers and nut. */
export function withWholeStacks(
  mates: readonly Pick<MateResponse, "id" | "mate">[],
  ids: readonly string[],
  added: readonly string[] = ids,
): string[] {
  const all = new Set(ids);
  for (const id of added) {
    for (const row of stackOf(mates, id)) all.add(row.instanceId);
  }
  return [...all];
}
