import { appearance, viewport } from "@loft/design/tokens";
import { describe, expect, it } from "vitest";

import type { BodyAppearance } from "../api/parts";
import { bodyLook } from "../viewport/looks/lookTypes";
import {
  appearanceLabel,
  appearanceOf,
  appearanceTint,
  bodyTints,
  customChoice,
  finishChoice,
  NAMED_FINISHES,
  sameAppearances,
  withAppearance,
} from "./appearances";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

describe("appearance choices", () => {
  it("offers the four named finishes from the tokens", () => {
    expect(NAMED_FINISHES).toEqual(["plastic", "aluminium", "steel", "rubber"]);
    expect(finishChoice("steel")).toEqual({
      finish: "steel",
      color: appearance.finishes.steel.color.toLowerCase(),
    });
  });

  it("normalises a custom colour and refuses one that is not #rrggbb", () => {
    expect(customChoice(" #C2552E ")).toEqual({
      finish: "custom",
      color: "#c2552e",
    });
    expect(customChoice("red")).toBeNull();
    expect(customChoice("#fff")).toBeNull();
  });

  it("names the default, a finish and a custom colour", () => {
    expect(appearanceLabel(null)).toBe("Default");
    expect(appearanceLabel(finishChoice("rubber"))).toBe("Rubber");
    expect(appearanceLabel({ finish: "custom", color: "#123456" })).toBe(
      "Custom #123456",
    );
  });
});

describe("withAppearance", () => {
  const steel: BodyAppearance = {
    base_feature_id: B,
    finish: "steel",
    color: "#6e7680",
  };

  it("sets several bodies at once and keeps the others", () => {
    const next = withAppearance([steel], [A], finishChoice("plastic"));
    expect(next.map((e) => [e.base_feature_id, e.finish])).toEqual([
      [A, "plastic"],
      [B, "steel"],
    ]);
  });

  it("replaces a body's appearance rather than adding a second", () => {
    const next = withAppearance([steel], [B], finishChoice("rubber"));
    expect(next).toHaveLength(1);
    expect(next[0]?.finish).toBe("rubber");
  });

  it("clears back to the default grey with null", () => {
    expect(withAppearance([steel], [B], null)).toEqual([]);
  });

  it("compares lists regardless of order and case", () => {
    const a = withAppearance([], [A, B], finishChoice("plastic"));
    const b = [...a]
      .reverse()
      .map((e) => ({ ...e, color: e.color.toUpperCase() }));
    expect(sameAppearances(a, b)).toBe(true);
    expect(sameAppearances(a, [steel])).toBe(false);
  });

  it("reads one body's appearance, null for the default", () => {
    expect(appearanceOf([steel], B)).toEqual({
      finish: "steel",
      color: "#6e7680",
    });
    expect(appearanceOf([steel], A)).toBeNull();
    expect(appearanceOf(undefined, A)).toBeNull();
  });
});

describe("turning the grain", () => {
  const across = { grain: "across" } as const;
  const along = { grain: "along" } as const;
  const red: BodyAppearance = {
    base_feature_id: B,
    finish: "custom",
    color: "#c00000",
    look: "wood_oak",
  };

  it("gives a body with only a material no color of its own", () => {
    const turned = withAppearance([], [A], across);
    expect(turned).toMatchObject([
      { base_feature_id: A, turned: true, material_look: true },
    ]);
    expect(appearanceOf(turned, A)).toBeNull();
    expect(bodyTints(turned).size).toBe(0);
    expect(withAppearance(turned, [A], along)).toEqual([]);
  });

  it("keeps the look of a body that has one", () => {
    const turned = withAppearance([red], [A, B], across);
    expect(turned[1]).toEqual({ ...red, turned: true });
    expect(turned[0]?.material_look).toBe(true);
    expect(sameAppearances(turned, [red])).toBe(false);
    expect(withAppearance(turned, [A, B], along)).toEqual([red]);
  });

  it("follows the material when that is changed later", () => {
    const [stored] = withAppearance([], [A], across);
    for (const material of ["spf_lumber", "plywood"] as const) {
      expect(bodyLook(stored, material)).toEqual({
        ...bodyLook(null, material),
        turned: true,
      });
    }
  });
});

describe("appearanceTint", () => {
  it("is the matcap identity for a colour as light as the matcap body", () => {
    expect(appearanceTint("#ffffff")).toBe("#ffffff");
    expect(appearanceTint(viewport.matcap.body.toLowerCase())).toBe("#ffffff");
  });

  it("divides by the matcap body so the lit body lands on the colour", () => {
    const tint = appearanceTint("#2a2d31");
    const n = (hex: string, at: number) =>
      Number.parseInt(hex.slice(1 + at * 2, 3 + at * 2), 16);
    for (let channel = 0; channel < 3; channel += 1) {
      const landed =
        (n(tint, channel) * n(viewport.matcap.body, channel)) / 255;
      expect(Math.abs(landed - n("#2a2d31", channel))).toBeLessThanOrEqual(1);
    }
  });
});

describe("tints for the scene", () => {
  it("keys each coloured body by its part-view key", () => {
    const tints = bodyTints([
      { base_feature_id: A, finish: "custom", color: "#ffffff" },
    ]);
    expect([...tints]).toEqual([[`body:${A}`, "#ffffff"]]);
    expect(bodyTints(undefined).size).toBe(0);
  });
});
