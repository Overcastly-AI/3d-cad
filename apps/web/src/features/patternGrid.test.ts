import { describe, expect, it } from "vitest";

import type { CylindricalFaceSignature, PatternParams } from "../api/parts";
import {
  buildPatternParams,
  defaultPatternForm,
  formFromPatternParams,
  patternSubmitBlocker,
} from "./pattern";
import {
  circularInstances,
  cylinderAxisPick,
  directionIndices,
  edgeAxisPick,
  linearInstances,
  originAxisPick,
  toggleSkip,
} from "./patternGrid";
import { scopeCandidates, toggleScopeFeature } from "./patternScope";

const X = { x: 1, y: 0, z: 0 };
const Y = { x: 0, y: 1, z: 0 };

function spec(over: Partial<Parameters<typeof linearInstances>[0]> = {}) {
  return {
    direction: X,
    distanceMm: 10,
    count: 3,
    distanceType: "spacing" as const,
    flip: false,
    symmetric: false,
    ...over,
  };
}

describe("instance layout mirrors the kernel", () => {
  it("lists a symmetric side after the forward side", () => {
    expect(directionIndices(3, false)).toEqual([0, 1, 2]);
    expect(directionIndices(3, true)).toEqual([0, 1, 2, -1, -2]);
  });

  it("places a 3 x 2 grid, j outer, i inner, seed left out", () => {
    const placed = linearInstances(
      spec(),
      spec({ direction: Y, count: 2 }),
      [],
    )!;
    expect(placed.map((p) => [p.i, p.j])).toEqual([
      [1, 0],
      [2, 0],
      [0, 1],
      [1, 1],
      [2, 1],
    ]);
    expect(placed[4]!.offset).toEqual({ x: 20, y: 10, z: 0 });
  });

  it("reads an extent as seed-to-last and a flip as the other way", () => {
    const placed = linearInstances(
      spec({ distanceMm: 30, count: 4, distanceType: "extent", flip: true }),
      null,
      [],
    )!;
    expect(placed.map((p) => p.offset.x)).toEqual([-10, -20, -30]);
  });

  it("marks skipped instances and toggles them in a stable order", () => {
    const skip = toggleSkip(toggleSkip([], 2, 1), 1, 0);
    expect(skip).toEqual([
      { i: 1, j: 0 },
      { i: 2, j: 1 },
    ]);
    expect(toggleSkip(skip, 1, 0)).toEqual([{ i: 2, j: 1 }]);
    const placed = linearInstances(
      spec(),
      spec({ direction: Y, count: 2 }),
      skip,
    )!;
    expect(placed.filter((p) => p.skipped).map((p) => [p.i, p.j])).toEqual([
      [1, 0],
      [2, 1],
    ]);
  });

  it("turns a ring about its axis by angle / count per step", () => {
    const ring = circularInstances(
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 1 },
      360,
      4,
      { x: 10, y: 0, z: 0 },
      [{ i: 2 }],
    )!;
    expect(ring.map((p) => p.angleDeg)).toEqual([90, 180, 270]);
    expect(ring[0]!.offset.x).toBeCloseTo(-10, 12);
    expect(ring[0]!.offset.y).toBeCloseTo(10, 12);
    expect(ring[1]!.skipped).toBe(true);
  });
});

describe("the form writes the grid fields only when set", () => {
  it("keeps a plain row's params exactly as before", () => {
    const params = buildPatternParams(defaultPatternForm(), "mm")!;
    expect(params.pattern).toEqual({
      kind: "linear",
      direction: X,
      spacing_mm: 10,
      count: 3,
    });
  });

  it("writes direction 2, extent, flip, symmetric and in-range skips", () => {
    const form = {
      ...defaultPatternForm(),
      distanceType: "extent" as const,
      spacingInput: "40",
      symmetric: true,
      secondOn: true,
      count2Input: "3",
      flip2: true,
      skip: [
        { i: -1, j: 2 },
        { i: 9, j: 0 },
      ],
    };
    const params = buildPatternParams(form, "mm")!;
    expect(params.pattern).toEqual({
      kind: "linear",
      direction: X,
      spacing_mm: 40,
      count: 3,
      distance_type: "extent",
      symmetric: true,
      direction_2: { direction: Y, spacing_mm: 10, count: 3, flip: true },
      skip: [{ i: -1, j: 2 }],
    });
    // Round trip: the stored params come back as the same form fields.
    const again = formFromPatternParams(params as PatternParams, "mm");
    expect(buildPatternParams(again, "mm")).toEqual(params);
  });

  it("refuses a direction 2 parallel to direction 1", () => {
    const form = {
      ...defaultPatternForm(),
      secondOn: true,
      direction2: "-x" as const,
    };
    expect(patternSubmitBlocker(form, "mm")).toBe(
      "Direction 2 must not be parallel to direction 1.",
    );
  });
});

const CYL: CylindricalFaceSignature = {
  surface: "cylinder",
  subshape_type: "face",
  axis_origin: { x: 30, y: 30, z: 0 },
  axis_dir: { x: 0, y: 0, z: -1 },
  radius_mm: 5,
  centroid: { x: 30, y: 30, z: 5 },
};

describe("a picked circular axis", () => {
  it("stores an origin axis by name", () => {
    const form = {
      ...defaultPatternForm(),
      kind: "circular" as const,
      axisPick: originAxisPick("Y"),
      flipAxis: true,
      skip: [{ i: 3, j: 0 }],
    };
    expect(buildPatternParams(form, "mm")!.pattern).toEqual({
      kind: "circular",
      axis_point: { x: 0, y: 0, z: 0 },
      axis_direction: Y,
      angle_deg: 360,
      count: 3,
      axis_ref: { kind: "origin_axis", axis: "Y" },
      flip: true,
    });
  });

  it("anchors a cylindrical face and senses it canonically", () => {
    const pick = cylinderAxisPick(CYL, "f1");
    expect(pick.label).toBe("Ø10 cylindrical face");
    expect(pick.direction).toEqual({ x: -0, y: -0, z: 1 });
    expect(pick.ref).toEqual({
      kind: "cylinder_face",
      anchor: { kind: "feature", feature_id: "f1" },
      signature: CYL,
    });
    const form = {
      ...defaultPatternForm(),
      kind: "circular" as const,
      axisPick: pick,
    };
    const params = buildPatternParams(form, "mm")!;
    const again = formFromPatternParams(params as PatternParams, "mm");
    expect(again.axisPick?.label).toBe("Ø10 cylindrical face");
    expect(buildPatternParams(again, "mm")).toEqual(params);
  });

  it("reads a circular edge's centre and normal, refuses a spline", () => {
    const circle = {
      subshape_type: "edge" as const,
      curve: "circle" as const,
      end_a: { x: 35, y: 30, z: 10 },
      end_b: { x: 35, y: 30, z: 10 },
      midpoint: { x: 25, y: 30, z: 10 },
      length_mm: 31.4,
    };
    const ring = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({
      x: 30 + 5 * Math.cos((k * Math.PI) / 4),
      y: 30 + 5 * Math.sin((k * Math.PI) / 4),
      z: 10,
    }));
    const pick = edgeAxisPick(circle, "f1", ring)!;
    expect(pick.point).toEqual({ x: 30, y: 30, z: 10 });
    expect(pick.direction.z).toBeCloseTo(1, 12);
    expect(pick.label).toBe("Ø10 circular edge");
    expect(edgeAxisPick({ ...circle, curve: "other" }, "f1")).toBeNull();
  });
});

describe("several features in one scope", () => {
  const a = { id: "a", name: "Boss1", subtractive: false };
  const b = { id: "b", name: "Pocket1", subtractive: true };
  it("keeps tree order and never empties", () => {
    expect(toggleScopeFeature([b], a, true, [a, b])).toEqual([a, b]);
    expect(toggleScopeFeature([a, b], a, false, [a, b])).toEqual([b]);
    expect(toggleScopeFeature([b], b, false, [a, b])).toEqual([b]);
  });

  it("offers only rows before the pattern under edit", () => {
    expect(scopeCandidates([], null)).toEqual([]);
  });
});
