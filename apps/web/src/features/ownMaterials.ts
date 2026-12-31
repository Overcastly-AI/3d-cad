/**
 * A person's own materials beside the library: the pure half.
 *
 * A part holds a whole copy of each one it is made of, and only one copy of a
 * material. So while it is in the part it is the part's copy that is listed,
 * weighed and drawn, whatever the original has become since; `outdated` says
 * where the two differ, and only `updated` replaces the copy.
 */
import { isInches, type LengthUnit } from "@loft/design";
import { isLookKey, type LookKey, looks } from "@loft/design/looks";

import type {
  Material,
  MaterialAssignment,
  MaterialKey,
} from "../api/materials";
import type {
  CustomMaterial,
  DensityUnit,
  MaterialFields,
  UserMaterial,
} from "../api/ownMaterials";

/** Anything a body can be made of, by the key a body names it with. */
export type KnownMaterial = Pick<
  Material,
  "also" | "density_kg_m3" | "name" | "source"
> & {
  key: MaterialKey;
  group: string;
  construction?: boolean | undefined;
  /** Set for a material of the user's own. */
  copy?: CustomMaterial | undefined;
};

export const YOURS = "Your materials";
export const IN_PART = "In this part";

export const customKey = (id: string): MaterialKey => `custom:${id}`;

const KG_M3_PER: Readonly<Record<DensityUnit, number>> = {
  "kg/m3": 1,
  "g/cm3": 1000,
  "lb/in3": 0.45359237 / 0.0254 ** 3,
};
export const DENSITY_UNITS = Object.keys(KG_M3_PER) as DensityUnit[];
export const densitySymbol = (unit: DensityUnit) => unit.replace("3", "³");

/** The unit a document's densities are listed in. */
export const densityUnitFor = (unit: LengthUnit): DensityUnit =>
  isInches(unit) ? "lb/in3" : "kg/m3";

/** "7,870" or "0.284": a density in *unit*, to the digits a handbook gives. */
export const densityIn = (kgM3: number, unit: DensityUnit): string =>
  Number(
    (kgM3 / KG_M3_PER[unit]).toPrecision(unit === "kg/m3" ? 4 : 3),
  ).toLocaleString("en-US", { maximumFractionDigits: 8 });

/** A density as it was typed. */
export const typedDensity = (
  copy: Pick<CustomMaterial, "density_text" | "density_unit">,
) => `${copy.density_text} ${densitySymbol(copy.density_unit)}`;

const MOST = 25_000;

/** What a typed density comes to in kg/m³, or why it is not one. */
export function readDensity(
  text: string,
  unit: DensityUnit,
): { kgM3: number } | { problem: string } {
  const typed = text.trim();
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(typed)) {
    return { problem: "Type a plain number, like 2.81." };
  }
  const kgM3 = Number(typed) * KG_M3_PER[unit];
  if (kgM3 <= 0) return { problem: "A density is more than 0." };
  if (kgM3 > MOST) {
    return {
      problem: `That is ${densityIn(kgM3, "kg/m3")} kg/m³, denser than any metal. Check the unit.`,
    };
  }
  return { kgM3 };
}

export const fieldsOf = (copy: CustomMaterial): MaterialFields => ({
  name: copy.name,
  density_text: copy.density_text,
  density_unit: copy.density_unit,
  look: copy.look,
  source_text: copy.source_text ?? "",
});

/** The copy a part takes of *material*. */
export const copyOf = (material: CustomMaterial): CustomMaterial => ({
  id: material.id,
  density_kg_m3: material.density_kg_m3,
  ...fieldsOf(material),
});

const fingerprint = (copy: CustomMaterial) =>
  JSON.stringify([copy.id, ...Object.values(fieldsOf(copy))]);

export const knownCopy = (
  copy: CustomMaterial,
  group: string = IN_PART,
): KnownMaterial => ({
  key: customKey(copy.id),
  name: copy.name,
  group,
  density_kg_m3: copy.density_kg_m3,
  source: copy.source_text ?? "",
  copy: copyOf(copy),
});

/** The library and the part's own copies: every name its bodies can have. */
export const knownMaterials = (
  library: readonly Material[],
  assignment: MaterialAssignment | null | undefined,
): KnownMaterial[] => [
  ...library,
  ...(assignment?.custom ?? []).map((copy) => knownCopy(copy)),
];

/** The user's own materials as the picker lists them for this part, then the
 * copies it holds that are not the user's. *held* is what the part had while
 * the picker was open, by key; *inUse* is what it has now. */
export function ownItems(
  mine: readonly UserMaterial[],
  held: ReadonlyMap<MaterialKey, KnownMaterial>,
  inUse: readonly MaterialKey[],
): KnownMaterial[] {
  const inPart = (key: MaterialKey) =>
    inUse.includes(key) ? held.get(key) : undefined;
  const yours = new Set(mine.map((one) => customKey(one.id)));
  return [
    ...mine.map((one) => ({
      ...(inPart(customKey(one.id)) ?? knownCopy(one)),
      group: YOURS,
    })),
    ...[...held.values()].filter(
      (one) => one.copy !== undefined && !yours.has(one.key),
    ),
  ];
}

/** The assignment without the copies nothing names any more. */
export function tidy(assignment: MaterialAssignment): MaterialAssignment {
  const { custom, ...rest } = assignment;
  const named = new Set([
    assignment.default_material ?? null,
    ...(assignment.bodies ?? []).map((body) => body.material),
  ]);
  const kept = (custom ?? []).filter((copy) => named.has(customKey(copy.id)));
  return kept.length === 0 ? rest : { ...rest, custom: kept };
}

/** *assignment* with *copy* in it, unless it holds one of that material. */
export const holding = (
  assignment: MaterialAssignment,
  copy: CustomMaterial | undefined,
): MaterialAssignment =>
  copy === undefined ||
  (assignment.custom ?? []).some((held) => held.id === copy.id)
    ? assignment
    : { ...assignment, custom: [...(assignment.custom ?? []), copyOf(copy)] };

/** What tells one assignment's copies from another's, by the key of each. */
export const copyPrints = (
  assignment: MaterialAssignment,
): ReadonlyMap<MaterialKey, string> =>
  new Map(
    (assignment.custom ?? []).map((copy) => [
      customKey(copy.id),
      fingerprint(copy),
    ]),
  );

export interface OutdatedCopy {
  held: CustomMaterial;
  now: CustomMaterial;
}

/** The part's copies whose originals have changed. */
export const outdated = (
  assignment: MaterialAssignment,
  mine: readonly UserMaterial[],
): OutdatedCopy[] =>
  (assignment.custom ?? []).flatMap((held) => {
    const now = mine.find((one) => one.id === held.id);
    return now === undefined || fingerprint(now) === fingerprint(held)
      ? []
      : [{ held, now }];
  });

/** *assignment* with its copy of *now* replaced by it. */
export const updated = (
  assignment: MaterialAssignment,
  now: CustomMaterial,
): MaterialAssignment => ({
  ...assignment,
  custom: (assignment.custom ?? []).map((held) =>
    held.id === now.id ? copyOf(now) : held,
  ),
});

/** What the change is, and what taking it does to the part. */
export function updateText({ held, now }: OutdatedCopy): string {
  const name =
    held.name === now.name
      ? `${held.name} changed in your materials`
      : `${held.name} is now ${now.name} in your materials`;
  return held.density_kg_m3 === now.density_kg_m3
    ? `${name}. Its density is the same, so the weight stays as it is.`
    : `${name}. Density: ${typedDensity(held)} here, ${typedDensity(now)} there. Updating changes the weight of this part.`;
}

/** What another window made of a material while it was being edited here, and
 * what saving does about it. */
export function changedElsewhere(
  before: CustomMaterial,
  now: CustomMaterial,
): string {
  const look = (key: string) => (isLookKey(key) ? looks[key].label : key);
  const parts: [string, string, string][] = [
    ["name", before.name, now.name],
    ["density", typedDensity(before), typedDensity(now)],
    ["source", before.source_text ?? "", now.source_text ?? ""],
    ["look", look(before.look), look(now.look)],
  ];
  const changed = parts
    .filter(([, was, is]) => was !== is)
    .map(([what, , is]) => `its ${what} is now ${is || "empty"}`);
  const said = changed.length === 0 ? "" : `: ${changed.join(", ")}`;
  return `This material was changed in another window${said}. Save again to replace that with what is here.`;
}

/** The look a new material starts with. */
export const NEW_LOOK: LookKey = "steel_machined";

/** What *from* gives a new material to start with. The library's density is
 * taken as it is kept, never rounded into another unit. */
export function duplicateOf(
  from: KnownMaterial,
  look: LookKey,
  names: readonly string[],
): MaterialFields {
  const taken = new Set(names.map((name) => name.toLowerCase()));
  let name = `${from.name} copy`.slice(0, 80);
  for (let n = 2; taken.has(name.toLowerCase()); n += 1) {
    name = `${from.name.slice(0, 70)} copy ${n}`;
  }
  return from.copy !== undefined
    ? { ...fieldsOf(from.copy), name, look }
    : {
        name,
        density_text: String(from.density_kg_m3),
        density_unit: "kg/m3",
        look,
        source_text: from.source.slice(0, 200),
      };
}
