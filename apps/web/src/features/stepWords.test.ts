import { describe, expect, it } from "vitest";

import type { FeatureResponse } from "../api/parts";
import { stepKind, stepWords } from "./stepWords";

const step = (id: string, type: string, params: object) =>
  ({ id, name: id, feature: { type, version: 1, params } }) as FeatureResponse;
const words = (type: string, params: object) =>
  stepWords(step("x", type, params).feature, "mm", "auto");
const kind = (type: string, params: object, others: FeatureResponse[] = []) =>
  stepKind(step("x", type, params).feature, others);

describe("stepWords", () => {
  it.each([
    ["extrude", { distance_mm: 30, operation: "cut" }, "Extrude 30 mm, cut"],
    [
      "extrude",
      { distance_mm: 30, extent: "through_all", operation: "cut" },
      "Extrude through all, cut",
    ],
    ["fillet", { radius_mm: 2 }, "Fillet, 2 mm radius"],
    [
      "hole",
      { diameter_mm: 8, depth: { kind: "through_all" } },
      "Hole 8 mm across, through all",
    ],
    ["revolve", { angle_deg: 90, operation: "add" }, "Revolve 90°, add"],
    ["sheet_metal_hem", {}, "Hem"],
  ])("%s", (type, params, said) => {
    expect(words(type, params)).toBe(said);
  });

  it("speaks the document's unit", () => {
    expect(
      stepWords(step("x", "shell", { thickness_mm: 25.4 }).feature, "in", 2),
    ).toBe("Shell, 1.00 in walls");
  });
});

describe("stepKind", () => {
  it("follows what the step does to the material", () => {
    expect(kind("extrude", { operation: "add" })).toBe("adds");
    expect(kind("sweep", { operation: "cut" })).toBe("removes");
    expect(kind("hole", {})).toBe("removes");
    expect(kind("boolean", { operation: "subtract" })).toBe("removes");
    expect(kind("fillet", {})).toBe("neither");
    expect(kind("datum", {})).toBe("neither");
  });

  it("gives a copy the kind of what it copies", () => {
    const hole = step("h", "hole", {});
    const boss = step("b", "extrude", { operation: "add" });
    const of = (...ids: string[]) => ({
      scope: {
        kind: "features",
        features: ids.map((feature_id) => ({ kind: "feature", feature_id })),
      },
    });
    expect(kind("pattern", of("h"), [hole, boss])).toBe("removes");
    expect(kind("mirror", of("h", "b"), [hole, boss])).toBe("neither");
    expect(kind("mirror", { scope: { kind: "body" } })).toBe("adds");
  });
});
