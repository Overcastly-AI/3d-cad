import { expect, it } from "vitest";

import type { MaterialAssignment } from "../api/materials";
import type { CustomMaterial, UserMaterial } from "../api/ownMaterials";
import { assignTo } from "./materialPick";
import { sameAssignment } from "./materials";
import {
  changedElsewhere,
  copyOf,
  customKey,
  densityIn,
  duplicateOf,
  knownCopy,
  outdated,
  ownItems,
  readDensity,
  updated,
  updateText,
  YOURS,
} from "./ownMaterials";

const held: CustomMaterial = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Mill plate",
  density_text: "2.81",
  density_unit: "g/cm3",
  density_kg_m3: 2810,
  look: "aluminum_machined",
  source_text: "Cert 4471",
};
const now: UserMaterial = {
  ...held,
  density_text: "2.90",
  density_kg_m3: 2900,
  version: 2,
  updated_at: "2026-12-31T00:00:00Z",
};
const KEY = customKey(held.id);
const NONE: MaterialAssignment = { default_material: null, bodies: [] };
const made = assignTo(NONE, null, KEY, held);

it("puts one copy in the part, and takes it out with its last use", () => {
  expect(made).toEqual({ ...NONE, default_material: KEY, custom: [held] });
  const both = assignTo(made, ["a"], KEY, now);
  // The part has it already: it is not swapped for the newer one.
  expect(both.custom).toEqual([held]);
  const one = assignTo(both, null, "steel_1018");
  expect(one.custom).toEqual([held]);
  expect(assignTo(one, ["a"], null)).not.toHaveProperty("custom");
  expect(assignTo(NONE, [], KEY, held)).toEqual(NONE);
});

it("offers an update only when the original differs, and says the weight", () => {
  expect(outdated(made, [{ ...now, ...held }])).toEqual([]);
  expect(outdated(made, [])).toEqual([]);
  const [change] = outdated(made, [now]);
  expect(updateText(change!)).toBe(
    "Mill plate changed in your materials. Density: 2.81 g/cm³ here, 2.90 g/cm³ there. Updating changes the weight of this part.",
  );
  expect(updateText({ held, now: { ...held, name: "Plate" } })).toBe(
    "Mill plate is now Plate in your materials. Its density is the same, so the weight stays as it is.",
  );
  const next = updated(made, now);
  expect(next.custom).toEqual([copyOf(now)]);
  expect(sameAssignment(made, next)).toBe(false);
});

it("lists a held one as the part has it, and a stranger's apart", () => {
  const inPart = new Map([[KEY, knownCopy(held)]]);
  expect(ownItems([now], inPart, [KEY])).toMatchObject([
    { group: YOURS, density_kg_m3: 2810 },
  ]);
  expect(ownItems([now], inPart, [])).toMatchObject([{ density_kg_m3: 2900 }]);
  expect(ownItems([], inPart, [])).toMatchObject([{ group: "In this part" }]);
});

it.each([
  ["2.81", "g/cm3", 2810],
  [".1", "lb/in3", 2767.99],
  ["2,81", "g/cm3", null],
  ["0", "kg/m3", null],
  ["2810", "g/cm3", null],
] as const)("reads %s %s", (text, unit, kgM3) => {
  const read = readDensity(text, unit);
  if (kgM3 === null) expect(read).toHaveProperty("problem");
  else expect("kgM3" in read && read.kgM3).toBeCloseTo(kgM3, 1);
});

it("writes a density in the document's unit", () => {
  expect(densityIn(7870, "kg/m3")).toBe("7,870");
  expect(densityIn(7870, "lb/in3")).toBe("0.284");
});

it("starts a duplicate from what it copies, under a free name", () => {
  const steel = {
    key: "steel_1018",
    name: "Steel (AISI 1018)",
    group: "",
    density_kg_m3: 7870,
    source: "ASM",
  };
  expect(duplicateOf(steel, "steel_machined", [])).toEqual({
    name: "Steel (AISI 1018) copy",
    density_text: "7870",
    density_unit: "kg/m3",
    look: "steel_machined",
    source_text: "ASM",
  });
  expect(
    duplicateOf(knownCopy(held), "steel_machined", ["mill plate COPY"]),
  ).toMatchObject({
    name: "Mill plate copy 2",
    density_text: "2.81",
  });
});

it("says what another window changed, and what saving does", () => {
  expect(changedElsewhere(held, { ...now, name: "Plate" })).toBe(
    "This material was changed in another window: its name is now Plate, its density is now 2.90 g/cm³. Save again to replace that with what is here.",
  );
});
