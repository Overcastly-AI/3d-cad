import { describe, expect, it } from "vitest";

import {
  exactLengths,
  formatArea,
  formatDro,
  formatExtents,
  formatLength,
  formatOverlapVolume,
  formatVec3,
  formatVolume,
} from "./format";

/**
 * The mass-props / bbox readouts honor the document unit (FINDINGS #17). The
 * stored value is always canonical mm/mm²/mm³; these convert at the display
 * boundary. An `mm` document is the identity; an `in` document divides by the
 * squared/cubed length factor, so a readout never prints raw mm under `in`.
 */
describe("readout formatting is unit-aware (FINDINGS #17)", () => {
  it("volume: mm document prints the raw grouped mm³ value", () => {
    expect(formatVolume(31391.38, "mm")).toBe("31,391.38");
  });

  it("volume: inch document converts mm³ → in³ (not the raw mm)", () => {
    // 31391.38 mm³ / 25.4³ = 1.9156… in³.
    expect(formatVolume(31391.38, "in")).toBe("1.9156");
  });

  it("area: inch document converts mm² → in²", () => {
    // 645.16 mm² = 1 in².
    expect(formatArea(645.16, "in")).toBe("1");
  });

  it("centroid vector: each component converts to the document unit", () => {
    expect(formatVec3({ x: 25.4, y: 50.8, z: 0 }, "in")).toBe("1, 2, 0");
    expect(formatVec3({ x: 10, y: 20, z: 30 }, "mm")).toBe("10, 20, 30");
  });

  it("extents: each span converts to the document unit", () => {
    expect(
      formatExtents({ x: 0, y: 0, z: 0 }, { x: 25.4, y: 50.8, z: 76.2 }, "in"),
    ).toBe("1 × 2 × 3");
    expect(
      formatExtents({ x: 0, y: 0, z: 0 }, { x: 10, y: 20, z: 30 }, "mm"),
    ).toBe("10 × 20 × 30");
  });
});

/**
 * Readout PRECISION follows the unit (FINDINGS burn-down 2026-07-25): two
 * fraction digits is right in mm and mush in a coarser unit. A unit 10^n times
 * bigger than a millimetre earns n more digits, so a small feature stays
 * legible in an inch document and every mm readout is unchanged.
 */
describe("readout precision is unit-aware", () => {
  it("keeps a small inch volume legible instead of rounding it to 0.01", () => {
    // 100 mm³ = 0.0061024 in³ — "0.01" at two digits, which reads as noise.
    expect(formatVolume(100, "in")).toBe("0.0061");
    expect(formatArea(100, "in")).toBe("0.155");
  });

  it("keeps a small inch length legible", () => {
    // A 0.8 mm sheet is 0.0315 in — "0.03" loses the gauge.
    expect(formatVec3({ x: 0.8, y: 1.6, z: 0 }, "in")).toBe("0.0315, 0.063, 0");
  });

  it("leaves every millimetre readout byte-identical", () => {
    expect(formatVolume(31391.384, "mm")).toBe("31,391.38");
    expect(formatArea(6451.617, "mm")).toBe("6,451.62");
    expect(formatVec3({ x: 0.125, y: 1, z: 0 }, "mm")).toBe("0.13, 1, 0");
  });

  it("scales with the unit: metres and feet earn more digits than cm", () => {
    // 1 mm in a metre document is 0.001 m — visible, not "0".
    expect(formatVec3({ x: 1, y: 0, z: 0 }, "m")).toBe("0.001, 0, 0");
    expect(formatVec3({ x: 1, y: 0, z: 0 }, "cm")).toBe("0.1, 0, 0");
    expect(formatVec3({ x: 1, y: 0, z: 0 }, "ft")).toBe("0.00328, 0, 0");
  });
});

/**
 * A clash overlap is a volume like any other, so it converts at the same
 * display boundary (the panel was the last mm-only readout on an inch page).
 * The one extra rule: a flagged pair must never read "0", so a value that would
 * vanish at the unit's precision falls back to scientific notation.
 */
describe("clash overlap volume", () => {
  it("reads in the document unit, not raw mm3", () => {
    expect(formatOverlapVolume(31391.38, "mm")).toBe("31,391.38");
    expect(formatOverlapVolume(31391.38, "in")).toBe("1.9156");
  });

  it("never rounds a genuine tiny overlap to zero (mm)", () => {
    expect(formatOverlapVolume(0.005, "mm")).toBe("5.0e-3");
    expect(formatOverlapVolume(0.01, "mm")).toBe("0.01");
  });

  it("never rounds a genuine tiny overlap to zero in a coarser unit", () => {
    // 0.02 mm3 is 1.2e-6 in3 — "0" at the inch readout precision.
    expect(formatOverlapVolume(0.02, "in")).toBe("1.2e-6");
    expect(formatOverlapVolume(0.02, "mm")).toBe("0.02");
  });

  it("leaves an exact zero alone", () => {
    expect(formatOverlapVolume(0, "in")).toBe("0");
  });
});

/**
 * The sketch DRO reads the cursor in the DOCUMENT unit, at that unit's fixed
 * readout precision. It printed canonical mm under every unit (an inch
 * document's X read "+25.40" for one inch).
 */
describe("the DRO readout", () => {
  it("is a signed machine readout in millimetres, unchanged", () => {
    expect(formatDro(12.5, "mm")).toBe("+12.50");
    expect(formatDro(-3, "mm")).toBe("-3.00");
    expect(formatDro(null, "mm")).toBe("—");
  });

  it("converts to the document unit, at fixed per-unit decimals", () => {
    expect(formatDro(25.4, "in")).toBe("+1.0000");
    expect(formatDro(-304.8, "ft")).toBe("-1.00000");
    expect(formatDro(15, "cm")).toBe("+1.500");
    expect(formatDro(2500, "m")).toBe("+2.50000");
  });

  it("never prints a negative zero", () => {
    expect(formatDro(-0.001, "mm")).toBe("+0.00");
    expect(formatDro(-0, "in")).toBe("+0.0000");
  });

  it("fits a 100 m reach in 10 characters in every unit", () => {
    // SketchDro's fixed X/Y columns are sized for exactly this.
    for (const unit of ["mm", "cm", "m", "in", "ft"] as const) {
      expect(formatDro(-99999.99, unit).length).toBeLessThanOrEqual(10);
    }
  });
});

const at = (n: number) => ({ x: n, y: n, z: n });

describe("the document's decimals", () => {
  it("are kept, zeros and all, in every readout", () => {
    expect(formatVolume(1234.5, "mm", 2)).toBe("1,234.50");
    expect(formatArea(645.16, "in", 3)).toBe("1.000");
    expect(formatExtents(at(0), at(25.4), "in", 1)).toBe("1.0 × 1.0 × 1.0");
    expect(formatVec3(at(1.26), "mm", 0)).toBe("1, 1, 1");
    expect(formatDro(12.5, "mm", 1)).toBe("+12.5");
  });

  it("never print a negative zero", () => {
    expect(formatVec3(at(-0.001), "mm", 2)).toBe("0.00, 0.00, 0.00");
  });

  it("still show an overlap too small for them", () => {
    expect(formatOverlapVolume(0.02, "mm", 1)).toBe("2.0e-2");
  });
});

describe("a document that shows fractions or significant digits", () => {
  const sixteenths = {
    kind: "fractions",
    denominator: 16,
    feet: false,
    places: 1,
  } as const;
  const three = { kind: "significant", digits: 3 } as const;

  it("writes lengths as fractions and an area with decimals", () => {
    expect(formatLength(292.1, "in", sixteenths)).toBe(`11 1/2"`);
    expect(formatVec3({ x: 25.4, y: 0, z: -12.7 }, "in", sixteenths)).toBe(
      `1", 0", -1/2"`,
    );
    expect(formatArea(645.16, "in", sixteenths)).toBe("1.0");
    expect(formatDro(12.7, "in", sixteenths)).toBe(`+1/2"`);
    expect(formatDro(-12.7, "in", sixteenths)).toBe(`-1/2"`);
  });

  it("gives the exact value only of what it rounded", () => {
    expect(exactLengths([11.46875 * 25.4], "in", sixteenths)).toBe(
      "11.46875 in",
    );
    expect(exactLengths([292.1], "in", sixteenths)).toBeUndefined();
    expect(exactLengths([12.3456], "mm", 2)).toBe("12.3456 mm");
    expect(exactLengths([12.3456], "mm", "auto")).toBeUndefined();
  });

  it("writes no minus on what rounds to zero", () => {
    expect(formatVec3({ x: -1e-7, y: -50, z: -0 }, "mm")).toBe("0, -50, 0");
  });

  it("never rounds a small overlap away in significant digits", () => {
    expect(formatOverlapVolume(0.00012345, "mm", three)).toBe("0.000123");
  });
});
