// @vitest-environment jsdom
import { looks } from "@loft/design/looks";
import { beforeEach, describe, expect, it } from "vitest";

import type { Material, MaterialAssignment } from "../api/materials";
import {
  assignTo,
  groupItems,
  keptOwn,
  LOOK_ITEMS,
  materialItems,
  materialsUnder,
  recentPicks,
  rememberPick,
} from "./materialPick";
import type { BodyMaterialRow } from "./materials";

const library = [
  { key: "steel_1018", name: "Steel 1018", density_kg_m3: 7870 },
  { key: "aluminium_6061", name: "Aluminium 6061", density_kg_m3: 2700 },
  { key: "white_oak", name: "White oak", density_kg_m3: 770 },
] as Material[];

describe("finding", () => {
  const found = (query: string) =>
    groupItems(materialItems(library), query).map(({ family, items }) => [
      family,
      items.map((item) => item.key),
    ]);

  it("groups by family", () => {
    expect(found("")).toEqual([
      ["Steel and iron", ["steel_1018"]],
      ["Aluminum", ["aluminium_6061"]],
      ["Wood", ["white_oak"]],
    ]);
  });

  it("matches every word, by name or family, in either spelling", () => {
    expect(found("aluminum 60")).toEqual([["Aluminum", ["aluminium_6061"]]]);
    for (const typed of ["alu", "alumini", "aluminiu"]) {
      expect(found(typed)).toEqual([["Aluminum", ["aluminium_6061"]]]);
    }
    expect(found("aluminium")).toEqual([["Aluminum", ["aluminium_6061"]]]);
    expect(found("wood")).toEqual([["Wood", ["white_oak"]]]);
    expect(found("oak steel")).toEqual([]);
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
