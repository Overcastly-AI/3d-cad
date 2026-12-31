// @vitest-environment jsdom
import { looks } from "@loft/design/looks";
import { beforeEach, describe, expect, it } from "vitest";

import type {
  Material,
  MaterialAssignment,
  MaterialKey,
} from "../api/materials";
import {
  assignTo,
  groupItems,
  keptOwn,
  listedMaterials,
  LOOK_ITEMS,
  materialItems,
  materialsInUse,
  materialsUnder,
  recentPicks,
  rememberPick,
} from "./materialPick";
import type { BodyMaterialRow } from "./materials";

const library = [
  {
    key: "aluminium_6061",
    name: "Aluminum 6061",
    group: "Aluminum",
    also: ["6061-T6"],
    density_kg_m3: 2700,
  },
  {
    key: "steel_1018",
    name: "Steel (AISI 1018)",
    group: "Carbon and alloy steel",
    density_kg_m3: 7870,
  },
  {
    key: "stainless_17_4ph",
    name: "Stainless (17-4 PH)",
    group: "Stainless steel",
    density_kg_m3: 7800,
  },
  {
    key: "titanium_6al_4v",
    name: "Titanium (Ti-6Al-4V)",
    group: "Titanium",
    also: ["Ti-64", "grade 5"],
    density_kg_m3: 4430,
  },
  {
    key: "white_oak",
    name: "White oak",
    group: "Wood",
    density_kg_m3: 759,
  },
  {
    key: "western_red_cedar",
    name: "Western red cedar",
    group: "Wood",
    construction: true,
    density_kg_m3: 388,
  },
] as Material[];

describe("finding", () => {
  it.each(["17-4ph", "17-4 PH", "174ph", "17-4"])(
    "finds 17-4 by %s",
    (query) => {
      const found = groupItems(materialItems(library), query);
      expect(found.flatMap((one) => one.items.map((item) => item.key))).toEqual(
        ["stainless_17_4ph"],
      );
    },
  );
  const found = (query: string) =>
    groupItems(materialItems(library), query).map(({ family, items }) => [
      family,
      items.map((item) => item.key),
    ]);

  it("groups by family, in the order served", () => {
    expect(found("")).toEqual([
      ["Aluminum", ["aluminium_6061"]],
      ["Carbon and alloy steel", ["steel_1018"]],
      ["Stainless steel", ["stainless_17_4ph"]],
      ["Titanium", ["titanium_6al_4v"]],
      ["Wood", ["white_oak", "western_red_cedar"]],
    ]);
  });

  it("matches every word, by any of its names, in either spelling", () => {
    for (const typed of ["alu", "aluminiu", "aluminium 60", "6061t6", "6061"]) {
      expect(found(typed), typed).toEqual([["Aluminum", ["aluminium_6061"]]]);
    }
    for (const typed of ["ti64", "Ti-64", "ti6al4v", "grade 5"]) {
      expect(found(typed), typed).toEqual([["Titanium", ["titanium_6al_4v"]]]);
    }
    expect(found("wood oak")).toEqual([["Wood", ["white_oak"]]]);
    expect(found("oak steel")).toEqual([]);
  });

  it("lists a building product with Construction on, or where it is used", () => {
    const listed = (on: boolean, used: MaterialKey[] = []) =>
      listedMaterials(library, on, new Set(used)).some(
        ({ key }) => key === "western_red_cedar",
      );
    expect(listed(false)).toBe(false);
    expect(listed(true)).toBe(true);
    expect(listed(false, ["western_red_cedar"])).toBe(true);
  });

  it("lists every look but the one for no material", () => {
    const listed = groupItems(LOOK_ITEMS, "").flatMap((group) => group.items);
    expect(listed).toHaveLength(Object.keys(looks).length - 1);
  });
});

describe("assigning", () => {
  const now: MaterialAssignment = {
    default_material: "steel_1018",
    bodies: [{ base_feature_id: "b", material: "white_oak" }],
  };
  it("counts the part's, a body's own and a member's as in use", () => {
    expect(
      materialsInUse([row("a", "spf_lumber"), row("d", null)], now),
    ).toEqual(["steel_1018", "white_oak", "spf_lumber"]);
  });

  const row = (id: string, material: BodyMaterialRow["material"]) =>
    ({
      baseFeatureId: id,
      material,
      override: id === "b" ? "white_oak" : null,
      evaluated: true,
    }) as BodyMaterialRow;

  it("puts several bodies in one change", () => {
    expect(assignTo(now, ["a", "c"], "aluminium_6061")).toEqual({
      default_material: "steel_1018",
      bodies: [
        { base_feature_id: "b", material: "white_oak" },
        { base_feature_id: "a", material: "aluminium_6061" },
        { base_feature_id: "c", material: "aluminium_6061" },
      ],
    });
  });

  const rows = [row("a", "steel_1018"), row("b", "white_oak")];

  it("gives the whole part a default and keeps the bodies' own", () => {
    const next = assignTo(now, null, "aluminium_6061");
    expect(next).toEqual({
      default_material: "aluminium_6061",
      bodies: now.bodies,
    });
    // What a hover shows is what the click gives.
    expect([...materialsUnder(rows, now, next).values()]).toEqual([
      "aluminium_6061",
      "white_oak",
    ]);
  });

  it("knows the bodies the part's material does not reach", () => {
    const names = (assignment: MaterialAssignment) =>
      keptOwn(rows, assignment).map((one) => one.baseFeatureId);
    expect(names(now)).toEqual(["b"]);
    expect(names({ ...now, default_material: null })).toEqual(["b"]);
    expect(names({ ...now, default_material: "white_oak" })).toEqual([]);
  });

  it("shows a framing member keeping what it is cut from", () => {
    const next = assignTo(now, null, "aluminium_6061");
    expect(materialsUnder([row("a", "spf_lumber")], now, next).get("a")).toBe(
      "spf_lumber",
    );
  });
});

describe("recently used", () => {
  beforeEach(() => localStorage.clear());

  it("keeps the last four of each kind, newest first", () => {
    for (const key of ["a", "b", "c", "d", "e", "b"]) {
      rememberPick("material", key);
    }
    rememberPick("appearance", "x");
    expect(recentPicks("material")).toEqual(["b", "e", "d", "c"]);
    expect(recentPicks("appearance")).toEqual(["x"]);
  });

  it("starts afresh from anything it cannot read", () => {
    localStorage.setItem("loft.materials.recent.v1", "{nope");
    expect(recentPicks("material")).toEqual([]);
  });
});
