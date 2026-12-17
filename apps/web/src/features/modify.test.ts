import { describe, expect, it } from "vitest";

import type {
  ChamferParams,
  EdgeSignature,
  FilletParams,
  PlanarFaceSignature,
} from "../api/parts";
import {
  buildChamferParams,
  buildEdgeSelector,
  buildFilletParams,
  canSubmitChamfer,
  canSubmitFillet,
  defaultChamferForm,
  defaultFilletForm,
  distanceError,
  EDGE_SELECTORS,
  edgeSelector,
  edgeSelectorId,
  emptyEdgeRule,
  filletSubmitBlocker,
  formFromChamferParams,
  formFromFilletParams,
  parseSizeMm,
  pickedFromChamferParams,
  pickedFromFilletParams,
  radiusError,
} from "./modify";

const SIG_A: EdgeSignature = {
  curve: "line",
  end_a: { x: 0, y: 0, z: 20 },
  end_b: { x: 20, y: 0, z: 20 },
  midpoint: { x: 10, y: 0, z: 20 },
  length_mm: 20,
  subshape_type: "edge",
};
const SIG_B: EdgeSignature = {
  curve: "line",
  end_a: { x: 0, y: 20, z: 20 },
  end_b: { x: 20, y: 20, z: 20 },
  midpoint: { x: 10, y: 20, z: 20 },
  length_mm: 20,
  subshape_type: "edge",
};

describe("edge selector", () => {
  it("offers the feature rules first, then the body predicates", () => {
    expect(EDGE_SELECTORS.map((o) => o.id)).toEqual([
      "between",
      "feature_edges",
      "all_edges",
      "axis_x",
      "axis_y",
      "axis_z",
    ]);
  });

  it("maps each id to its EdgeSelector predicate", () => {
    expect(edgeSelector("all_edges")).toEqual({ kind: "all_edges" });
    expect(edgeSelector("axis_x")).toEqual({
      kind: "axis_parallel",
      axis: "X",
    });
    expect(edgeSelector("axis_z")).toEqual({
      kind: "axis_parallel",
      axis: "Z",
    });
  });

  it("round-trips a selector back to its id", () => {
    expect(edgeSelectorId({ kind: "all_edges" })).toBe("all_edges");
    expect(edgeSelectorId({ kind: "axis_parallel", axis: "Y" })).toBe("axis_y");
  });
});

describe("buildEdgeSelector", () => {
  it("returns the predicate in rule mode (ignores picks + anchor)", () => {
    expect(buildEdgeSelector("rule", "axis_z", [SIG_A], "feat-1")).toEqual({
      kind: "axis_parallel",
      axis: "Z",
    });
  });

  it("returns a picked-edge selector in pick mode, tangent chain on", () => {
    expect(buildEdgeSelector("pick", "all_edges", [SIG_A], "feat-1")).toEqual({
      kind: "edges",
      tangent_chain: true,
      refs: [
        {
          kind: "subshape",
          feature_id: "feat-1",
          subshape_type: "edge",
          selector: { selector_version: 1, signature: SIG_A },
        },
      ],
    });
  });

  it("leaves tangent_chain out when it is switched off", () => {
    expect(
      buildEdgeSelector("pick", "all_edges", [SIG_A], "feat-1", {
        tangentChain: false,
      }),
    ).not.toHaveProperty("tangent_chain");
  });

  it("is null in pick mode with no anchor or no picks", () => {
    expect(buildEdgeSelector("pick", "all_edges", [SIG_A], null)).toBeNull();
    expect(buildEdgeSelector("pick", "all_edges", [], "feat-1")).toBeNull();
  });
});

describe("parseSizeMm", () => {
  it("accepts positive millimetres, rejects zero / negative / empty / NaN", () => {
    expect(parseSizeMm("5", "mm")).toBe(5);
    expect(parseSizeMm("2.5", "mm")).toBe(2.5);
    expect(parseSizeMm("0", "mm")).toBeNull();
    expect(parseSizeMm("-3", "mm")).toBeNull();
    expect(parseSizeMm("", "mm")).toBeNull();
    expect(parseSizeMm("abc", "mm")).toBeNull();
  });

  it("converts through the document unit", () => {
    expect(parseSizeMm("2", "in")).toBe(50.8);
    expect(parseSizeMm("2in", "mm")).toBe(50.8);
  });
});

describe("fillet form", () => {
  it("defaults to a 2 mm round of picked edges, tangent chain on", () => {
    // Fusion and SolidWorks open Fillet on edge pick (benchmark bracket
    // note 10); "By rule" then lands on Between features / faces.
    const form = defaultFilletForm();
    expect(form.radiusInput).toBe("2");
    expect(form.mode).toBe("pick");
    expect(form.tangentChain).toBe(true);
    expect(form.edges).toBe("between");
  });

  it("builds a predicate FilletParamsV1 in rule mode, null for a bad radius", () => {
    expect(
      buildFilletParams(
        { radiusInput: "5", mode: "rule", edges: "axis_z" },
        [],
        null,
        "mm",
      ),
    ).toEqual({
      radius_mm: 5,
      edges: { kind: "axis_parallel", axis: "Z" },
    } satisfies FilletParams);
    expect(
      buildFilletParams(
        { radiusInput: "0", mode: "rule", edges: "all_edges" },
        [],
        null,
        "mm",
      ),
    ).toBeNull();
    expect(
      canSubmitFillet(
        { radiusInput: "", mode: "rule", edges: "all_edges" },
        [],
        null,
        "mm",
      ),
    ).toBe(false);
  });

  it("builds a picked-edge FilletParamsV1 in pick mode", () => {
    const params = buildFilletParams(
      { radiusInput: "5", mode: "pick", edges: "all_edges" },
      [SIG_A],
      "feat-1",
      "mm",
    );
    expect(params).toEqual({
      radius_mm: 5,
      edges: {
        kind: "edges",
        tangent_chain: true,
        refs: [
          {
            kind: "subshape",
            feature_id: "feat-1",
            subshape_type: "edge",
            selector: { selector_version: 1, signature: SIG_A },
          },
        ],
      },
    } satisfies FilletParams);
  });

  it("cannot submit a pick-mode fillet with no picks", () => {
    expect(
      canSubmitFillet(
        { radiusInput: "5", mode: "pick", edges: "all_edges" },
        [],
        "feat-1",
        "mm",
      ),
    ).toBe(false);
  });

  it("round-trips a predicate fillet into the form", () => {
    const params: FilletParams = { radius_mm: 3, edges: { kind: "all_edges" } };
    expect(formFromFilletParams(params, "mm")).toEqual({
      radiusInput: "3",
      mode: "rule",
      edges: "all_edges",
      tangentChain: false,
      rule: { ...emptyEdgeRule() },
      // Carried so a no-op Save sends every stored number back exactly.
      stored: params,
    });
    expect(pickedFromFilletParams(params)).toEqual([]);
  });

  it("seeds the radius in the document unit (mm → in)", () => {
    const params: FilletParams = {
      radius_mm: 25.4,
      edges: { kind: "all_edges" },
    };
    expect(formFromFilletParams(params, "in").radiusInput).toBe("1");
  });

  it("round-trips a picked-edge fillet into pick mode + its signatures", () => {
    const params: FilletParams = {
      radius_mm: 4,
      edges: {
        kind: "edges",
        refs: [
          {
            kind: "subshape",
            feature_id: "feat-1",
            subshape_type: "edge",
            selector: { selector_version: 1, signature: SIG_A },
          },
          {
            kind: "subshape",
            feature_id: "feat-1",
            subshape_type: "edge",
            selector: { selector_version: 1, signature: SIG_B },
          },
        ],
      },
    };
    expect(formFromFilletParams(params, "mm").mode).toBe("pick");
    expect(pickedFromFilletParams(params)).toEqual([SIG_A, SIG_B]);
  });

  it("flags a non-positive radius, stays quiet while empty", () => {
    expect(radiusError("", "mm")).toBeNull();
    expect(radiusError("5", "mm")).toBeNull();
    expect(radiusError("0", "mm")).toContain("positive");
  });
});

describe("chamfer form", () => {
  it("defaults to a 1 mm bevel of picked edges", () => {
    const form = defaultChamferForm();
    expect(form.distanceInput).toBe("1");
    expect(form.mode).toBe("pick");
    expect(form.edges).toBe("between");
  });

  it("builds a predicate ChamferParamsV1 in rule mode, null for a bad value", () => {
    expect(
      buildChamferParams(
        { distanceInput: "1.5", mode: "rule", edges: "axis_x" },
        [],
        null,
        "mm",
      ),
    ).toEqual({
      distance_mm: 1.5,
      edges: { kind: "axis_parallel", axis: "X" },
    } satisfies ChamferParams);
    expect(
      buildChamferParams(
        { distanceInput: "-1", mode: "rule", edges: "all_edges" },
        [],
        null,
        "mm",
      ),
    ).toBeNull();
    expect(
      canSubmitChamfer(
        { distanceInput: "2", mode: "rule", edges: "all_edges" },
        [],
        null,
        "mm",
      ),
    ).toBe(true);
  });

  it("builds a picked-edge ChamferParamsV1 in pick mode", () => {
    const params = buildChamferParams(
      { distanceInput: "2", mode: "pick", edges: "all_edges" },
      [SIG_B],
      "feat-1",
      "mm",
    );
    expect(params?.edges).toEqual({
      kind: "edges",
      tangent_chain: true,
      refs: [
        {
          kind: "subshape",
          feature_id: "feat-1",
          subshape_type: "edge",
          selector: { selector_version: 1, signature: SIG_B },
        },
      ],
    });
  });

  it("round-trips a predicate chamfer into the form", () => {
    const params: ChamferParams = {
      distance_mm: 2,
      edges: { kind: "axis_parallel", axis: "Y" },
    };
    expect(formFromChamferParams(params, "mm")).toEqual({
      distanceInput: "2",
      mode: "rule",
      edges: "axis_y",
      tangentChain: false,
      rule: { ...emptyEdgeRule() },
      stored: params,
    });
    expect(pickedFromChamferParams(params)).toEqual([]);
  });

  it("flags a non-positive distance, stays quiet while empty", () => {
    expect(distanceError("", "mm")).toBeNull();
    expect(distanceError("1", "mm")).toBeNull();
    expect(distanceError("0", "mm")).toContain("positive");
  });
});

const FLOOR: PlanarFaceSignature = {
  subshape_type: "face",
  surface: "plane",
  normal: { x: 0, y: 0, z: 1 },
  centroid: { x: 15, y: 40, z: 2 },
  area_mm2: 2000,
};

describe("rule fillets (FILLET-RULES)", () => {
  const ribsXFloor = {
    radiusInput: "0.5",
    mode: "rule" as const,
    edges: "between" as const,
    rule: {
      a: { features: ["ribs"], faces: [] },
      b: { features: [], faces: [FLOOR] },
      convexity: "concave" as const,
    },
  };

  it("builds ribs x floor as a between rule, the face anchored", () => {
    expect(buildFilletParams(ribsXFloor, [], "body-1", "mm")).toEqual({
      radius_mm: 0.5,
      edges: {
        kind: "between",
        a: { features: [{ kind: "feature", feature_id: "ribs" }] },
        b: {
          faces: [
            {
              kind: "subshape",
              feature_id: "body-1",
              subshape_type: "face",
              selector: { selector_version: 1, signature: FLOOR },
            },
          ],
        },
        convexity: "concave",
      },
    } satisfies FilletParams);
  });

  it("round-trips a stored rule through the form unchanged", () => {
    const stored = buildFilletParams(ribsXFloor, [], "body-1", "mm");
    expect(stored).not.toBeNull();
    if (stored === null) return;
    const form = formFromFilletParams(stored, "mm");
    expect(form.mode).toBe("rule");
    expect(form.edges).toBe("between");
    expect(buildFilletParams(form, [], "body-1", "mm")).toEqual(stored);
  });

  it("says what a rule still needs", () => {
    const oneSide = {
      ...ribsXFloor,
      rule: { ...ribsXFloor.rule, b: { features: [], faces: [] } },
    };
    expect(filletSubmitBlocker(oneSide, [], "body-1", "mm")).toBe(
      "Choose what each side of the rule takes.",
    );
    expect(
      filletSubmitBlocker(
        { ...oneSide, edges: "feature_edges" },
        [],
        "body-1",
        "mm",
      ),
    ).toBeNull();
    expect(
      filletSubmitBlocker(
        { ...oneSide, edges: "feature_edges", rule: emptyEdgeRule() },
        [],
        "body-1",
        "mm",
      ),
    ).toBe("Choose the features whose edges to round.");
  });

  it("keeps a pick stored before tangent chains existed unchanged", () => {
    const stored: FilletParams = {
      radius_mm: 1,
      edges: {
        kind: "edges",
        refs: [
          {
            kind: "subshape",
            feature_id: "feat-1",
            subshape_type: "edge",
            selector: { selector_version: 1, signature: SIG_A },
          },
        ],
      },
    };
    const form = formFromFilletParams(stored, "mm");
    expect(form.tangentChain).toBe(false);
    expect(buildFilletParams(form, [SIG_A], "feat-1", "mm")).toEqual(stored);
  });
});
