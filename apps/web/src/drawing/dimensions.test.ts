import { describe, expect, it } from "vitest";

import type { EdgeSignature } from "../api/drawings";
import {
  edgeSignatureKey,
  formatDimensionLabel,
  formatHoleCallout,
} from "./dimensions";

const vec = (x: number, y: number, z: number) => ({ x, y, z });

/** The straight 40 mm bottom edge (end_a (0,0,0) → end_b (40,0,0)). */
const lineSig = (): EdgeSignature => ({
  curve: "line",
  end_a: vec(0, 0, 0),
  end_b: vec(40, 0, 0),
  midpoint: vec(20, 0, 0),
  length_mm: 40,
  subshape_type: "edge",
});

describe("formatDimensionLabel", () => {
  it("prefixes each type and formats to a sensible precision", () => {
    expect(formatDimensionLabel("diameter", 10, "mm", "auto")).toBe("Ø10");
    expect(formatDimensionLabel("radius", 5, "mm", "auto")).toBe("R5");
    expect(formatDimensionLabel("linear", 40, "mm", "auto")).toBe("40");
    expect(formatDimensionLabel("angular", 90, "deg", "auto")).toBe("90°");
  });

  it("auto is ISO 129 (2 places, zeros dropped); explicit precision keeps them", () => {
    expect(formatDimensionLabel("linear", 41.2311, "mm", "auto")).toBe("41.23");
    expect(formatDimensionLabel("linear", 6.6, "mm", "auto")).toBe("6.6");
    expect(formatDimensionLabel("linear", -0.001, "mm", "auto")).toBe("0");
    expect(formatDimensionLabel("linear", 40, "mm", 3)).toBe("40.000");
    expect(formatDimensionLabel("angular", 22.5, "deg", "auto")).toBe("22.5°");
  });

  it("keeps a dimension stored without a precision printing as it always did", () => {
    expect(formatDimensionLabel("linear", 12.345, "mm")).toBe("12.345");
    expect(formatDimensionLabel("linear", 40, "mm", null)).toBe("40.000");
    expect(formatDimensionLabel("angular", 90, "deg")).toBe("90.0°");
  });

  it("writes a hole callout the way the sheet stamps it", () => {
    expect(
      formatHoleCallout({
        count: 4,
        diameter_mm: 9,
        thru: true,
        depth_mm: null,
      }),
    ).toBe("4X Ø9 THRU");
    expect(
      formatHoleCallout({
        count: 1,
        diameter_mm: 6.6,
        thru: false,
        depth_mm: 5,
      }),
    ).toBe("Ø6.6 x 5 DEEP");
    expect(
      formatHoleCallout({
        count: 4,
        diameter_mm: 6.6,
        thru: true,
        cbore_diameter_mm: 11,
        cbore_depth_mm: 6.4,
      }),
    ).toBe("4X Ø6.6 THRU, CBORE Ø11 x 6.4 DEEP");
    expect(
      formatHoleCallout({
        count: 1,
        diameter_mm: 6,
        thru: true,
        csink_diameter_mm: 12,
        csink_angle_deg: 90,
      }),
    ).toBe("Ø6 THRU, CSK Ø12 x 90°");
  });
});

describe("edgeSignatureKey", () => {
  it("is rounding-stable across full-precision jitter", () => {
    const a = lineSig();
    const b = { ...lineSig(), length_mm: 40.00000001 };
    // The key rounds coordinates to 3dp so re-projection jitter still matches.
    expect(edgeSignatureKey(a)).toBe(edgeSignatureKey(b));
  });

  it("distinguishes different edges", () => {
    const circle: EdgeSignature = {
      ...lineSig(),
      curve: "circle",
      midpoint: vec(25, 12.5, 0),
    };
    expect(edgeSignatureKey(lineSig())).not.toBe(edgeSignatureKey(circle));
  });
});
