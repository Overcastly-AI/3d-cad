/**
 * What the material picker offers and what a choice does: the pure half.
 *
 * A MATERIAL is what a body is made of. It sets the mass, and the look unless
 * the body has an appearance of its own. An APPEARANCE is only what it looks
 * like. The two are stored apart, as Fusion's physical material and appearance
 * are, so changing one never changes the other.
 */
import { type LookKey, looks, surfaces } from "@loft/design/looks";

import type { MaterialAssignment, MaterialKey } from "../api/materials";
import type { CustomMaterial } from "../api/ownMaterials";
import {
  type DrawnLook,
  lookOf,
  materialLook,
} from "../viewport/looks/lookTypes";
import {
  type BodyMaterialRow,
  noOverrideLabel,
  withBodyMaterial,
  withDefaultMaterial,
} from "./materials";
import { holding, type KnownMaterial, tidy } from "./ownMaterials";

/** One thing to pick: a material, or a look. */
export interface PickItem<K extends string> {
  key: K;
  name: string;
  family: string;
  look: LookKey;
  /** What a search finds it by: its name, its family and its other names. */
  words: string;
  /** Its density, kg/m³ (materials only). */
  density: number | null;
}

/** The looks' families, in the order an engineer meets them. Materials come
 * from the server in the order of theirs. */
const FAMILIES = [
  "Steel and iron",
  "Aluminum",
  "Brass and copper",
  "Plastic",
  "Rubber",
  "Wood",
  "Concrete",
  "Glass",
  "Paint and powder coat",
  "Building",
  "Other",
] as const;

/** The served materials, each with the look it gives. */
export function materialItems(
  library: readonly KnownMaterial[],
): PickItem<MaterialKey>[] {
  return library.map((material) => ({
    key: material.key,
    name: material.name,
    family: material.group,
    look: materialLook(
      material.key,
      material.copy === undefined ? [] : [material.copy],
    ).look,
    words: [material.name, material.group, ...(material.also ?? [])].join(" "),
    density: material.density_kg_m3,
  }));
}

/** The materials to list: building products only with the Construction add-on,
 * and those *inUse* always. */
export const listedMaterials = (
  library: readonly KnownMaterial[],
  construction: boolean,
  inUse: { has: (key: MaterialKey) => boolean },
): KnownMaterial[] =>
  library.filter(
    (material) =>
      construction || material.construction !== true || inUse.has(material.key),
  );

/** Every material a part or its bodies have. */
export const materialsInUse = (
  rows: readonly BodyMaterialRow[],
  assignment: MaterialAssignment,
): MaterialKey[] =>
  [
    assignment.default_material ?? null,
    ...(assignment.bodies ?? []).map((body) => body.material),
    ...rows.map((row) => row.material),
  ].filter((key) => key !== null);

const order = (family: string) =>
  (FAMILIES as readonly string[]).indexOf(family);

/** Every look but the one that stands for no material. */
export const LOOK_ITEMS: readonly PickItem<LookKey>[] = (
  Object.keys(looks) as LookKey[]
)
  .filter((key) => key !== "unassigned")
  .map((key) => ({
    key,
    name: looks[key].label,
    family: looks[key].group,
    look: key,
    words: `${looks[key].label} ${looks[key].group}`,
    density: null,
  }))
  .sort((a, b) => order(a.family) - order(b.family));

/** Either spelling of aluminum, from its first letters on, and a grade with or
 * without its hyphens: `ti64` is `Ti-64`. */
const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/alumini/g, "alumin")
    .replace(/[-./]/g, "");

/** *items* with every word of *query* in what they are found by, by family. */
export function groupItems<K extends string>(
  items: readonly PickItem<K>[],
  query: string,
): { family: string; items: PickItem<K>[] }[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  // A grade is typed with or without its space: `17-4ph` is `17-4 PH`.
  const found = (text: string, run: string) => (word: string) =>
    text.includes(word) || (/\d/.test(word) && run.includes(word));
  const groups = new Map<string, PickItem<K>[]>();
  for (const item of items) {
    const text = plain(item.words);
    if (!words.every(found(text, text.replace(/\s+/g, "")))) continue;
    const group = groups.get(item.family);
    if (group === undefined) groups.set(item.family, [item]);
    else group.push(item);
  }
  return [...groups].map(([family, own]) => ({ family, items: own }));
}

/** Bodies to change (none yet when empty); null is the whole part. */
export type PickTargets = readonly string[] | null;

/** The part's assignment with *material* on the targets. The whole part takes
 * it as its default and leaves every body's own; null takes a body back to the
 * default. */
export function assignTo(
  assignment: MaterialAssignment,
  targets: PickTargets,
  material: MaterialKey | null,
  /** What *material* is, when it is one of the user's own. */
  copy?: CustomMaterial,
): MaterialAssignment {
  const held = holding(assignment, copy);
  if (targets === null) return withDefaultMaterial(held, material);
  return tidy(
    targets.reduce<MaterialAssignment>(
      (next, id) => withBodyMaterial(next, id, material),
      held,
    ),
  );
}

/** The bodies the part's material does not reach: they have another of their
 * own. */
export const keptOwn = (
  rows: readonly BodyMaterialRow[],
  assignment: MaterialAssignment,
): BodyMaterialRow[] =>
  rows.filter(
    (row) =>
      row.override !== null &&
      row.override !== (assignment.default_material ?? null),
  );

/** A body cut from its Build member's material, whatever the part's is. */
export const fromMember = (
  row: BodyMaterialRow,
  assignment: MaterialAssignment,
): boolean =>
  noOverrideLabel(row, assignment.default_material ?? null) === "From member";

/** What each body would be made of under *next*. */
export function materialsUnder(
  rows: readonly BodyMaterialRow[],
  assignment: MaterialAssignment,
  next: MaterialAssignment,
): ReadonlyMap<string, MaterialKey | null> {
  const own = new Map(
    (next.bodies ?? []).map((one) => [one.base_feature_id, one.material]),
  );
  return new Map(
    rows.map((row) => [
      row.baseFeatureId,
      own.get(row.baseFeatureId) ??
        (fromMember(row, assignment)
          ? row.material
          : (next.default_material ?? null)),
    ]),
  );
}

const RECENT = "loft.materials.recent.v1";
const KEPT = 4;
export type PickKind = "material" | "appearance";

/** What was used last, newest first; empty when storage is not to be had. */
export function recentPicks(kind: PickKind): readonly string[] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(RECENT) ?? "{}");
    const list = (all as Record<string, unknown> | null)?.[kind];
    return Array.isArray(list)
      ? list.filter((key): key is string => typeof key === "string")
      : [];
  } catch {
    return [];
  }
}

export function rememberPick(kind: PickKind, key: string): readonly string[] {
  const next = [
    key,
    ...recentPicks(kind).filter((other) => other !== key),
  ].slice(0, KEPT);
  const other = kind === "material" ? "appearance" : "material";
  try {
    localStorage.setItem(
      RECENT,
      JSON.stringify({ [kind]: next, [other]: recentPicks(other) }),
    );
  } catch {
    // Private browsing, or full: this session goes without.
  }
  return next;
}

/** Whether a look has a direction to turn. */
export const hasGrain = (drawn: DrawnLook): boolean =>
  ["wood", "plies", "glued", "brushed"].includes(
    surfaces[lookOf(drawn).surface].kind,
  );
