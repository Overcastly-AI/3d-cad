/**
 * What the copies a pattern or a mirror places are called. They have no row in
 * the tree and no name of their own, only a seed, so they are named by it:
 * "Rubber foot, pattern copy 2". Copy 1 is the first after the seed.
 */
import type {
  InstancePlacementResult,
  InstanceResponse,
} from "../api/assemblies";
import { partNameOf } from "./partFailures";
import type { NestedPart } from "./subAssemblies";

export function copyNames(
  instances: readonly Pick<
    InstanceResponse,
    "id" | "name" | "ref_document_id"
  >[],
  placed: readonly InstancePlacementResult[],
  nested?: ReadonlyMap<string, NestedPart>,
): Map<string, string> {
  const byPath = new Map(
    placed.map((row) => [(row.path ?? []).join("/"), row.instance_id]),
  );
  const names = new Map<string, string>();
  for (const { instance_id, pattern, mirror, path } of placed) {
    const seedId = pattern?.seed_instance_id ?? mirror?.seed_instance_id;
    const seed = instances.find((i) => i.id === seedId);
    if (seed === undefined) continue;
    // "<1>" only tells one copy of a part from another.
    const alone = instances.every(
      (i) => i === seed || i.ref_document_id !== seed.ref_document_id,
    );
    const copy = pattern
      ? `pattern copy ${pattern.index}`
      : mirror?.opposite_hand
        ? "opposite-hand copy"
        : "mirror copy";
    // A copied sub-assembly is drawn as the parts inside it.
    const inside = nested?.get(
      byPath.get([seed.id, ...(path ?? []).slice(1)].join("/")) ?? "",
    );
    names.set(
      instance_id,
      `${alone ? partNameOf(seed.name) : seed.name}, ${copy}` +
        (inside === undefined ? "" : ` / ${inside.name}`),
    );
  }
  return names;
}
