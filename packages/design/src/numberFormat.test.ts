import { describe, expect, it } from "vitest";

import {
  type FractionFormat,
  fractionText,
  isRounded,
  numberFormatOf,
  significantText,
} from "./numberFormat";
import {
  formatLength,
  formatMass,
  isPartialLength,
  parseLength,
} from "./units";

const nearest = (denominator: number, feet = false): FractionFormat => ({
  kind: "fractions",
  denominator,
  feet,
  places: 2,
});

describe("fractions of an inch", () => {
  it.each([
    [11.46875, 32, `11 15/32"`],
    [11.5, 16, `11 1/2"`],
    [0.75, 16, `3/4"`],
    [12, 16, `12"`],
    [0, 16, `0"`],
    [-2.25, 16, `-2 1/4"`],
    [1 / 128, 128, `1/128"`],
    // Rounded, so marked: down, up into the next inch, and away to nothing.
    [11.46875, 16, `~11 1/2"`],
    [11.99, 16, `~12"`],
    [0.01, 16, `~0"`],
    [-0.01, 16, `~0"`],
    [1 / 3, 64, `~21/64"`],
  ])("%d to 1/%d is %s", (inches, denominator, text) => {
    expect(fractionText(inches, nearest(denominator))).toBe(text);
  });

  it.each([
    [63.5, `5' 3 1/2"`],
    [60, `5' 0"`],
    [11.5, `11 1/2"`],
    [-63.5, `-5' 3 1/2"`],
    [71.99, `~6' 0"`],
  ])("%d in feet and inches is %s", (inches, text) => {
    expect(fractionText(inches, nearest(16, true))).toBe(text);
  });

  it("does not call the kernel's last digits a rounding", () => {
    expect(fractionText(11.5 + 1e-8, nearest(16))).toBe(`11 1/2"`);
    // A stored mm value cannot hold every inch size exactly.
    expect(
      formatLength(11.46875 * 25.4, "in", { decimalPlaces: nearest(32) }),
    ).toBe(`11 15/32"`);
  });

  it("rounds a half up whatever the conversion left of it", () => {
    for (let n = 1; n < 400; n += 2) {
      const mm = (n / 32) * 25.4;
      const up = fractionText((n + 1) / 32, nearest(16));
      expect(formatLength(mm, "in", { decimalPlaces: nearest(16) })).toBe(
        `~${up}`,
      );
    }
  });

  it("reads back as what it says, whenever it is exact", () => {
    for (let n = 0; n <= 40 * 128; n += 7) {
      const text = fractionText(n / 128, nearest(128, true));
      expect(text.startsWith("~")).toBe(false);
      expect(parseLength(text, "in")).toBeCloseTo((n / 128) * 25.4, 9);
    }
  });

  it("leaves a mass to the document's decimals", () => {
    expect(
      formatMass(453.59237, "in", {
        massUnit: "lb",
        decimalPlaces: nearest(16),
      }),
    ).toBe("1.00 lb");
  });
});

describe("significant digits", () => {
  const three = { kind: "significant", digits: 3 } as const;
  it.each([
    [2.5, "2.50"],
    [1234.6, "1230"],
    [0.0012345, "0.00123"],
    [0, "0"],
    [-1e-15, "0"],
    [1e9, "1000000000"],
  ])("%d is %s", (value, text) => {
    expect(significantText(value, three)).toBe(text);
  });
});

describe("what a document's settings come to", () => {
  const settings = {
    size_display: "feet_fractions",
    fraction_denominator: 32,
    significant_digits: 5,
    decimal_places: 1,
  } as const;
  it("has no fractions in metric, and does in feet", () => {
    expect(numberFormatOf(settings, "mm")).toBe(1);
    expect(numberFormatOf(settings, "ft")).toEqual({
      kind: "fractions",
      denominator: 32,
      feet: true,
      places: 1,
    });
  });
  it("knows a rounded size from a whole one", () => {
    expect(isRounded(11.46875, "in", nearest(16))).toBe(true);
    expect(isRounded(11.46875, "in", nearest(32))).toBe(false);
    expect(isRounded(1 / 24, "ft", nearest(2))).toBe(false);
    expect(isRounded(1.125, "in", 2)).toBe(true);
    expect(isRounded(1.25, "in", 2)).toBe(false);
    expect(isRounded(1.2345, "mm", { kind: "significant", digits: 3 })).toBe(
      true,
    );
    expect(isRounded(1.2345, "mm", "auto")).toBe(false);
  });
});

describe("a dash in a typed size", () => {
  it("joins a whole number only to a fraction a tape has", () => {
    expect(parseLength("11-15/32", "in")).toBeCloseTo(11.46875 * 25.4, 9);
    for (const text of ["11-10/3", "11-15/12", "11-17/16", "11-1/10"]) {
      expect(parseLength(text, "in"), text).toBeNull();
    }
    // After feet there is nothing to subtract from.
    expect(parseLength(`5'-3 1/2"`, "in")).toBeCloseTo(63.5 * 25.4, 9);
  });
  it("waits for one still being typed", () => {
    for (const text of ["11-", "11-15/", "11-1/"]) {
      expect(isPartialLength(text), text).toBe(true);
    }
  });
});
