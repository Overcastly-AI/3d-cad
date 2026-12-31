/**
 * What the assembly's tree lists, worked out from the graph
 * (docs/design/workspace-redesign/README.md): which components share a row,
 * which are fasteners, which can still move, and which are drawn from an older
 * version of their part. No React, so it is unit-tested.
 */
import type {
  InstanceResponse,
  JointMate,
  Mate,
  MateResponse,
} from "../api/assemblies";
import { mateInstanceIds } from "./mates";
import { partNameOf } from "./partFailures";

/** One part, and every component that is a copy of it. */
export interface ComponentGroup<T = InstanceResponse> {
  readonly key: string;
  /** The part's name. A component alone is shown by its own name instead. */
  readonly name: string;
  readonly fastener: boolean;
  /** In the order they were added; never empty. */
  readonly instances: readonly T[];
  /** A copy listed by itself while others are too: its row keeps the number. */
  readonly numbered?: true;
}

export interface ComponentGroups<T = InstanceResponse> {
  readonly parts: readonly ComponentGroup<T>[];
  readonly fasteners: readonly ComponentGroup<T>[];
}

/**
 * The component rows, in order of first use. Copies of one part share a row.
 * Library screws of one size are written into the project more than once, so
 * those are matched by their designation and by what they are made of, which is
 * said where one size comes in several. With *identical* off (a setting), every
 * component has its own row.
 */
export function componentGroups<
  T extends Pick<
    InstanceResponse,
    "id" | "name" | "ref_document_id" | "ref_document_kind"
  >,
>(
  instances: readonly T[],
  isFastener: (instance: T) => boolean,
  documentName: (instance: T) => string | undefined = () => undefined,
  materialOf: (instance: T) => string | undefined = () => undefined,
  identical = true,
): ComponentGroups<T> {
  const copies = new Map<string, number>();
  const groups = new Map<
    string,
    {
      name: string;
      fastener: boolean;
      material?: string | undefined;
      /** What its copies have in common. */
      same: string;
      instances: T[];
    }
  >();
  for (const instance of instances) {
    const fastener = isFastener(instance);
    // A copy can be renamed; the row they share keeps the part's name.
    const name = documentName(instance) ?? partNameOf(instance.name);
    const material = fastener ? materialOf(instance) : undefined;
    const same = fastener
      ? `fastener:${name}:${material ?? ""}`
      : `${instance.ref_document_kind}:${instance.ref_document_id}`;
    copies.set(same, (copies.get(same) ?? 0) + 1);
    const key = identical ? same : `alone:${instance.id}`;
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, {
        name,
        fastener,
        material,
        same,
        instances: [instance],
      });
    } else group.instances.push(instance);
  }
  const sizes = new Map<string, number>();
  for (const { name, fastener } of groups.values())
    if (fastener) sizes.set(name, (sizes.get(name) ?? 0) + 1);
  const all = [...groups].map(([key, { name, material, same, ...group }]) => ({
    key,
    name:
      group.fastener && (sizes.get(name) ?? 0) > 1
        ? `${name}, ${material ?? "no material"}`
        : name,
    ...group,
    ...(!identical && (copies.get(same) ?? 0) > 1
      ? { numbered: true as const }
      : {}),
  }));
  return {
    parts: all.filter((group) => !group.fastener),
    fasteners: all.filter((group) => group.fastener),
  };
}

/** What one relation mate leaves free of a component's six freedoms. */
const MATE_LEAVES: Record<Exclude<Mate["type"], "joint">, number> = {
  coincident: 3,
  distance: 3,
  concentric: 2,
  angle: 5,
  lock: 0,
};
/** What a joint leaves free, by its motion. */
const JOINT_LEAVES: Record<JointMate["motion"], number> = {
  rigid: 0,
  revolute: 1,
  slider: 1,
  cylindrical: 2,
  planar: 3,
  ball: 3,
};

/** A component that can still move, by how many degrees of freedom. Null where
 * only the solver could say how the assembly's are shared out. */
export type Freedoms = ReadonlyMap<string, number | null>;

/**
 * The components that can still move, as SolidWorks marks each one: nothing
 * leads from them to a fixed component, or what does leaves them a motion. A
 * part on a hinge is one of them.
 *
 * Counted where one chain of joints holds a component. In a closed loop, or
 * where several mates hold one pair and may repeat each other, only the solver
 * knows; *remaining* is its total for the assembly, and what the counted ones
 * leave over of it decides those.
 *
 * @param componentOf the top-level component a mate's end belongs to
 * @param remaining the solver's count; null while there is none to trust
 */
export function freedoms(
  instances: readonly Pick<InstanceResponse, "id" | "grounded">[],
  mates: readonly Pick<MateResponse, "id" | "mate">[],
  remaining: number | null = null,
  componentOf: (instanceId: string) => string = (id) => id,
): Freedoms {
  // What is fixed to each other moves as one; everything grounded is one.
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    const up = parent.get(id);
    return up === undefined || up === id ? id : find(up);
  };
  const FIXED = "";
  for (const { id, grounded } of instances) if (grounded) parent.set(id, FIXED);
  const links = mates.map(({ mate }) => {
    const [a, b] = mateInstanceIds(mate).map(componentOf) as [string, string];
    const leaves =
      mate.type === "joint"
        ? JOINT_LEAVES[mate.motion]
        : MATE_LEAVES[mate.type];
    if (leaves === 0) {
      const [one, other] = [find(a), find(b)];
      // The fixed group stays the root.
      if (one !== other)
        if (one === FIXED) parent.set(other, one);
        else parent.set(one, other);
    }
    return { a, b, leaves };
  });
  // One edge for each two groups that are joined; null for several mates.
  const beside = new Map<string, Map<string, number | null>>();
  const join = (one: string, other: string, leaves: number) => {
    const edges = beside.get(one) ?? new Map<string, number | null>();
    edges.set(other, edges.has(other) ? null : leaves);
    beside.set(one, edges);
  };
  for (const { a, b, leaves } of links) {
    const [one, other] = [find(a), find(b)];
    if (one === other) continue;
    join(one, other, leaves);
    join(other, one, leaves);
  }

  /** By group: its freedoms, or null for "only the solver knows". */
  const free = new Map<string, number | null>();
  let counted = 0;
  let unsure = 0;
  let single: string[] = [];
  const walk = (root: string, own: number) => {
    const reached = [root];
    const from = new Map<string, string>();
    free.set(root, own);
    let edges = 0;
    let known = own;
    let doubtful = 0;
    const behind: string[] = [];
    for (const at of reached) {
      for (const [next, leaves] of beside.get(at) ?? []) {
        edges += 1;
        if (from.get(at) === next) continue;
        if (free.has(next)) continue;
        from.set(next, at);
        reached.push(next);
        const so = free.get(at) ?? null;
        const sure = leaves !== null && so !== null;
        free.set(next, sure ? Math.min(6, so + leaves) : null);
        if (!sure) behind.push(next);
        if (leaves === null) doubtful += 1;
        else known += leaves;
      }
    }
    // Every edge was met from both of its ends.
    if (edges / 2 > reached.length - 1) {
      for (const group of reached) if (group !== root) free.set(group, null);
      unsure += 2;
    } else {
      counted += known;
      unsure += doubtful;
      if (doubtful === 1) single = behind;
    }
    // Held to nothing fixed, all of it can go anywhere.
    if (own === 6) for (const group of reached) free.set(group, own);
  };
  walk(FIXED, 0);
  for (const { id } of instances) if (!free.has(find(id))) walk(find(id), 6);

  const left = remaining === null ? null : Math.max(0, remaining - counted);
  const out = new Map<string, number | null>();
  for (const { id } of instances) {
    const group = find(id);
    const count = free.get(group) ?? null;
    if (count !== null) {
      if (count > 0) out.set(id, count);
    } else if (left === null || left > 0) {
      // One pair alone is in doubt: what is left over is its own.
      const only = unsure === 1 && single.length === 1 && single[0] === group;
      out.set(id, only ? left : null);
    }
  }
  return out;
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
