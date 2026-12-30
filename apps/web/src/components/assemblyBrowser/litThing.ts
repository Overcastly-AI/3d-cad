/**
 * What the assembly's tree has lit, which is what the keys act on: the row
 * with the keyboard can be another one, or one that is not selected at all.
 */
import type { InstanceResponse, MateResponse } from "../../api/assemblies";
import type { MirrorResponse } from "../../api/mirrors";
import type { PatternResponse } from "../../api/patterns";
import type { ComponentGroups } from "../../assembly/assemblyTree";
import type { InnerParts } from "../../assembly/innerParts";
import {
  copiesKey,
  FASTENERS_KEY,
  mateKey,
  mirrorKey,
  patternKey,
} from "../../features/assemblyBrowserStore";
import type { AssemblyRowThing } from "./AssemblyBrowser";

/** All the components under a shared row, by its key. */
export function sharedThing(
  { parts, fasteners }: ComponentGroups,
  key: string,
): Extract<AssemblyRowThing, { is: "copies" }> | null {
  if (key === FASTENERS_KEY)
    return {
      is: "copies",
      key,
      name: "Fasteners",
      instances: fasteners.flatMap((group) => group.instances),
    };
  const group = [...parts, ...fasteners].find(
    (group) => copiesKey(group.key) === key,
  );
  return group === undefined
    ? null
    : { is: "copies", key, name: group.name, instances: group.instances };
}

export function litThing({
  selectedInstanceId,
  picked,
  pickedIds,
  groups,
  instances,
  mates,
  patterns,
  mirrors,
  inner,
}: {
  selectedInstanceId: string | null;
  picked: string | null;
  pickedIds: readonly string[];
  groups: ComponentGroups;
  instances: readonly InstanceResponse[];
  mates: readonly MateResponse[];
  patterns: readonly PatternResponse[];
  mirrors: readonly MirrorResponse[];
  inner: InnerParts;
}): AssemblyRowThing | null {
  if (selectedInstanceId !== null) {
    const instance = instances.find((i) => i.id === selectedInstanceId);
    return instance === undefined ? null : { is: "component", instance };
  }
  if (picked === null) return null;
  const part = inner.at(picked);
  if (part !== null) return { is: "inner", part };
  const mate = mates.find((m) => mateKey(m.id) === picked);
  if (mate !== undefined) return { is: "mate", mate };
  const pattern = patterns.find((p) => patternKey(p.id) === picked);
  if (pattern !== undefined) return { is: "pattern", pattern };
  const mirror = mirrors.find((m) => mirrorKey(m.id) === picked);
  if (mirror !== undefined) return { is: "mirror", mirror };
  // The ones that were picked: another window may have added a copy since, or
  // taken one away.
  const those = new Set(pickedIds);
  const some = instances.filter((i) => those.has(i.id));
  const name = sharedThing(groups, picked)?.name;
  return some.length === 0 || name === undefined
    ? null
    : { is: "copies", key: picked, name, instances: some };
}
