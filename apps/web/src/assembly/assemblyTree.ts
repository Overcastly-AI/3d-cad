/**
 * What the assembly's tree lists, worked out from the graph
 * (docs/design/workspace-redesign/README.md): which components share a row,
 * which are fasteners, which can still move, and which are drawn from an older
 * version of their part. No React, so it is unit-tested.
 */
import type { InstanceResponse, Mate, MateResponse } from "../api/assemblies";
import { mateInstanceIds } from "./mates";
import { partNameOf } from "./partFailures";

/** One part, and every component that is a copy of it. */
export interface ComponentGroup {
  readonly key: string;
  /** The part's name. A component alone is shown by its own name instead. */
  readonly name: string;
  readonly fastener: boolean;
  /** In the order they were added; never empty. */
  readonly instances: readonly InstanceResponse[];
}

export interface ComponentGroups {
  readonly parts: readonly ComponentGroup[];
  readonly fasteners: readonly ComponentGroup[];
}

/**
 * The component rows, in order of first use. Copies of one part share a row.
 * Library screws of one size are written into the project more than once, so
 * those are matched by their designation.
 */
export function componentGroups(
  instances: readonly InstanceResponse[],
  isFastener: (instance: InstanceResponse) => boolean,
): ComponentGroups {
  const groups = new Map<
    string,
    { name: string; fastener: boolean; instances: InstanceResponse[] }
  >();
  for (const instance of instances) {
    const fastener = isFastener(instance);
    const name = partNameOf(instance.name);
    const key = fastener
      ? `fastener:${name}`
      : `${instance.ref_document_kind}:${instance.ref_document_id}`;
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, { name, fastener, instances: [instance] });
    } else group.instances.push(instance);
  }
  const all = [...groups].map(([key, group]) => ({ key, ...group }));
  return {
    parts: all.filter((group) => !group.fastener),
    fasteners: all.filter((group) => group.fastener),
  };
}

/** How many of a component's six freedoms a relation mate takes at most. */
const TAKES: Record<Exclude<Mate["type"], "joint">, number> = {
  coincident: 3,
  distance: 3,
  concentric: 4,
  angle: 1,
  lock: 6,
};

/**
 * The components that can still move and were not given a joint to move on:
 * nothing leads from them to a fixed component, or their mates cannot hold all
 * six freedoms. Never one that may be held: past six the mates may or may not
 * repeat each other, which only the solver knows. A part on a hinge is meant to
 * turn, so it is not one either.
 *
 * @param componentOf the top-level component a mate's end belongs to
 */
export function looseComponents(
  instances: readonly Pick<InstanceResponse, "id" | "grounded">[],
  mates: readonly Pick<MateResponse, "id" | "mate">[],
  componentOf: (instanceId: string) => string = (id) => id,
): ReadonlySet<string> {
  const beside = new Map<string, string[]>();
  const held = new Map<string, number>();
  for (const { mate } of mates) {
    const [a, b] = mateInstanceIds(mate).map(componentOf) as [string, string];
    const takes = mate.type === "joint" ? 6 : TAKES[mate.type];
    for (const [one, other] of [
      [a, b],
      [b, a],
    ] as const) {
      beside.set(one, [...(beside.get(one) ?? []), other]);
      held.set(one, (held.get(one) ?? 0) + takes);
    }
  }
  const fixed = instances.filter((i) => i.grounded).map((i) => i.id);
  const reached = new Set(fixed);
  for (const id of reached) {
    for (const next of beside.get(id) ?? []) reached.add(next);
  }
  return new Set(
    instances
      .filter(
        ({ id, grounded }) =>
          !grounded && (!reached.has(id) || (held.get(id) ?? 0) < 6),
      )
      .map(({ id }) => id),
  );
}

/** What a component was last drawn from, by id. */
export type DrawnFrom = ReadonlyMap<string, string>;

/** The version of its document each component would be built from now. */
export function currentVersions(
  instances: readonly InstanceResponse[],
  versionOf: (instance: InstanceResponse) => string | undefined,
): DrawnFrom | null {
  const versions = new Map<string, string>();
  for (const instance of instances) {
    const version = versionOf(instance);
    // Still being read: nothing can be said about any of them.
    if (version === undefined) return null;
    versions.set(instance.id, version);
  }
  return versions;
}

/** The components whose shape on screen is not of their document as it is. */
export function outOfDateComponents(
  drawn: DrawnFrom | null,
  current: DrawnFrom | null,
): ReadonlySet<string> {
  if (drawn === null || current === null) return new Set();
  return new Set(
    [...current].filter(([id, v]) => drawn.get(id) !== v).map(([id]) => id),
  );
}
