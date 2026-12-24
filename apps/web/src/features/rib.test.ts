import { describe, expect, it } from "vitest";

import type { FeatureResponse } from "../api/parts";
import type { RibParams } from "../api/partTypes";
import {
  buildRibParams,
  defaultRibForm,
  defaultRibSketchId,
  formFromRibParams,
  ribName,
  ribSketchOptions,
  ribSubmitBlocker,
} from "./rib";

const line = (
  id: string,
  a: [number, number],
  b: [number, number],
  construction = false,
) => ({
  id,
  kind: "line",
  construction,
  start: { x: a[0], y: a[1] },
  end: { x: b[0], y: b[1] },
});

function sketch(id: string, entities: unknown[]): FeatureResponse {
  return {
    id,
    name: id.toUpperCase(),
    feature: { type: "sketch", version: 1, params: { entities } },
  } as unknown as FeatureResponse;
}

const TRIANGLE = [
  line("a", [0, 0], [10, 0]),
  line("b", [10, 0], [0, 10]),
  line("c", [0, 10], [0, 0]),
];
const TREE = [
  sketch("closed", TRIANGLE),
  sketch("open", [line("a", [0, 0], [10, 0])]),
  sketch("cross", [line("a", [0, 0], [9, 0]), line("b", [4, -4], [4, 4])]),
  sketch("guides", [line("a", [0, 0], [9, 0], true)]),
  sketch("later", TRIANGLE),
];

const STORED: RibParams = {
  profile: { kind: "feature", feature_id: "open" },
  direction: "normal",
  thickness_mm: 1.5,
  side: "one_side",
  extent: "distance",
  distance_mm: 12.7,
  flip: true,
  draft_angle_deg: 1.5,
  thickness_at: "base",
};

describe("ribSketchOptions", () => {
  it("lists sketches with curves and says which are open", () => {
    expect(ribSketchOptions(TREE).map((o) => [o.id, o.open])).toEqual([
      ["closed", false],
      ["open", true],
      ["cross", true],
      ["later", false],
    ]);
  });

  it("stops at the rib under edit", () => {
    expect(ribSketchOptions(TREE, "cross").map((o) => o.id)).toEqual([
      "closed",
      "open",
    ]);
  });

  it("starts a new rib on the latest open sketch", () => {
    expect(defaultRibSketchId(ribSketchOptions(TREE))).toBe("cross");
    expect(defaultRibSketchId(ribSketchOptions([TREE[0]!]))).toBe("");
    const web = {
      ...TREE[0]!,
      id: "web",
      feature: {
        type: "rib",
        version: 1,
        params: {
          ...STORED,
          profile: { kind: "feature", feature_id: "cross" },
        },
      },
    } as unknown as FeatureResponse;
    expect(defaultRibSketchId(ribSketchOptions([...TREE, web]))).toBe("open");
  });
});

describe("buildRibParams", () => {
  it("defaults to a symmetric rib to next", () => {
    expect(buildRibParams(defaultRibForm("open"), "mm")).toEqual({
      profile: { kind: "feature", feature_id: "open" },
      direction: "parallel",
      thickness_mm: 3,
      side: "symmetric",
      extent: "to_next",
      distance_mm: 10,
      flip: false,
      draft_angle_deg: 0,
      thickness_at: "top",
    });
  });

  it("opens a rib saved before there was a draft without one", () => {
    const old: Partial<RibParams> = { ...STORED };
    delete old.draft_angle_deg;
    delete old.thickness_at;
    expect(
      buildRibParams(formFromRibParams(old as RibParams, "mm"), "mm"),
    ).toEqual({
      ...old,
      draft_angle_deg: 0,
      thickness_at: "top",
    });
  });

  it.each(["mm", "in"] as const)("round-trips a stored rib in %s", (unit) => {
    expect(buildRibParams(formFromRibParams(STORED, unit), unit)).toEqual(
      STORED,
    );
  });

  it("reads inches", () => {
    const form = { ...defaultRibForm("open"), thicknessInput: "0.25" };
    expect(buildRibParams(form, "in")?.thickness_mm).toBeCloseTo(6.35, 12);
  });

  it("says what is missing", () => {
    const form = defaultRibForm("open");
    const blocked = (change: object) =>
      ribSubmitBlocker({ ...form, ...change }, "mm");
    expect(blocked({})).toBeNull();
    expect(blocked({ sketchId: "" })).toMatch(/sketch/);
    expect(blocked({ thicknessInput: "0" })).toMatch(/thickness/);
    expect(blocked({ draftInput: "" })).toMatch(/draft/);
    expect(blocked({ draftInput: "-1" })).toMatch(/draft/);
    expect(blocked({ draftInput: "30" })).toBeNull();
    expect(blocked({ draftInput: "31" })).toMatch(/draft/);
    // The depth is asked for only when it is used.
    expect(blocked({ depthInput: "" })).toBeNull();
    expect(blocked({ depthInput: "", extent: "distance" })).toMatch(/depth/);
    expect(buildRibParams({ ...form, thicknessInput: "" }, "mm")).toBeNull();
  });
});

describe("ribName", () => {
  it("counts ribs and webs apart, and past a taken name", () => {
    const rib: RibParams = { ...STORED, direction: "parallel" };
    const named = (name: string) => ({ ...TREE[0]!, name });
    expect(ribName(STORED, [])).toBe("Web1");
    expect(ribName(rib, [named("Rib1"), named("Web1"), named("Rib2")])).toBe(
      "Rib3",
    );
  });
});
