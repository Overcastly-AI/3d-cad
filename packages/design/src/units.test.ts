import { describe, expect, it } from "vitest";

import {
  areaUnitLabel,
  formatAngle,
  formatLength,
  formatMass,
  fromGrams,
  fromMm,
  fromMmArea,
  fromMmVolume,
  isCarpenterLength,
  isPartialLength,
  lengthEntryText,
  lengthExpression,
  LENGTH_UNITS,
  type LengthUnit,
  MASS_G_PER_UNIT,
  massUnitFor,
  MM_PER_UNIT,
  parseLength,
  toMm,
  volumeUnitLabel,
} from "./units";

const FACTORS: Array<[LengthUnit, number]> = [
  ["mm", 1],
  ["cm", 10],
  ["m", 1000],
  ["in", 25.4],
  ["ft", 304.8],
];

describe("MM_PER_UNIT", () => {
  it("uses the exact factors, in both directions", () => {
    for (const [unit, factor] of FACTORS) {
      expect(MM_PER_UNIT[unit]).toBe(factor);
      // A whole unit is exactly its factor in mm.
      expect(toMm(1, unit)).toBe(factor);
      // And back.
      expect(fromMm(factor, unit)).toBe(1);
    }
  });

  it("covers every LengthUnit and nothing else", () => {
    expect(Object.keys(MM_PER_UNIT).sort()).toEqual([...LENGTH_UNITS].sort());
  });
});

describe("toMm / fromMm", () => {
  it("round-trips an arbitrary value through each unit", () => {
    for (const [unit] of FACTORS) {
      for (const value of [0, 1, 2.5, -3.75, 123.456]) {
        expect(fromMm(toMm(value, unit), unit)).toBeCloseTo(value, 9);
      }
    }
  });

  it("converts known imperial anchors exactly", () => {
    expect(toMm(2, "in")).toBe(50.8);
    expect(toMm(1, "in")).toBe(25.4);
    expect(fromMm(25.4, "in")).toBe(1);
    expect(fromMm(50.8, "in")).toBe(2);
    expect(toMm(1, "ft")).toBe(304.8);
    expect(toMm(2, "cm")).toBe(20);
    expect(toMm(0.5, "m")).toBe(500);
  });
});

describe("parseLength", () => {
  it("reads a bare number in the document unit", () => {
    expect(parseLength("50", "mm")).toBe(50);
    expect(parseLength("2", "in")).toBe(50.8);
    expect(parseLength("1", "ft")).toBe(304.8);
    expect(parseLength("3.5", "cm")).toBe(35);
    expect(parseLength("0.5", "m")).toBe(500);
  });

  it("lets an explicit suffix override the document unit", () => {
    expect(parseLength("2in", "mm")).toBe(50.8);
    expect(parseLength("2 in", "mm")).toBe(50.8);
    expect(parseLength("50mm", "in")).toBe(50);
    expect(parseLength("25.4 mm", "in")).toBe(25.4);
    expect(parseLength("3.5 cm", "in")).toBe(35);
    expect(parseLength("1ft", "mm")).toBe(304.8);
    expect(parseLength("2m", "mm")).toBe(2000);
  });

  it("is case-insensitive on the suffix", () => {
    expect(parseLength("2IN", "mm")).toBe(50.8);
    expect(parseLength("2In", "mm")).toBe(50.8);
    expect(parseLength("50MM", "in")).toBe(50);
  });

  it("distinguishes mm from m and cm from m", () => {
    expect(parseLength("5mm", "in")).toBe(5);
    expect(parseLength("5m", "in")).toBe(5000);
    expect(parseLength("5cm", "in")).toBe(50);
  });

  it("tolerates surrounding whitespace", () => {
    expect(parseLength("  10  ", "mm")).toBe(10);
    expect(parseLength("  2  in ", "mm")).toBe(50.8);
    expect(parseLength("\t3.5\tcm\t", "mm")).toBe(35);
  });

  it("accepts negative and signed values (gaps/offsets can be signed)", () => {
    expect(parseLength("-2", "in")).toBe(-50.8);
    expect(parseLength("-25.4mm", "in")).toBe(-25.4);
    expect(parseLength("+3", "mm")).toBe(3);
  });

  it("accepts zero", () => {
    expect(parseLength("0", "in")).toBe(0);
    expect(parseLength("0mm", "in")).toBe(0);
    expect(parseLength("-0", "mm")).toBe(-0);
  });

  it("accepts leading/trailing decimal points", () => {
    expect(parseLength(".5", "cm")).toBe(5);
    expect(parseLength("5.", "mm")).toBe(5);
  });

  it("returns null on empty / whitespace-only input", () => {
    expect(parseLength("", "mm")).toBeNull();
    expect(parseLength("   ", "mm")).toBeNull();
  });

  it("returns null on non-numeric / NaN input", () => {
    expect(parseLength("abc", "mm")).toBeNull();
    expect(parseLength("NaN", "mm")).toBeNull();
    expect(parseLength("1.2.3", "mm")).toBeNull();
    expect(parseLength("5e3", "mm")).toBeNull(); // no scientific notation
    expect(parseLength("--5", "mm")).toBeNull();
  });

  it("returns null on an unknown unit suffix", () => {
    expect(parseLength("5px", "mm")).toBeNull();
    expect(parseLength("5 yd", "mm")).toBeNull();
    expect(parseLength("5cc", "mm")).toBeNull();
  });
});

describe("formatLength", () => {
  it("formats canonical mm into the document unit with a suffix", () => {
    expect(formatLength(50.8, "in")).toBe("2 in");
    expect(formatLength(25.4, "in")).toBe("1 in");
    expect(formatLength(10, "mm")).toBe("10 mm");
    expect(formatLength(20, "cm")).toBe("2 cm");
    expect(formatLength(1000, "m")).toBe("1 m");
    expect(formatLength(304.8, "ft")).toBe("1 ft");
  });

  it("trims trailing zeros", () => {
    expect(formatLength(10, "mm")).toBe("10 mm");
    expect(formatLength(2.5, "mm")).toBe("2.5 mm");
    expect(formatLength(50.8, "in")).toBe("2 in"); // not "2.0000 in"
  });

  it("omits the suffix when asked", () => {
    expect(formatLength(50.8, "in", { unitSuffix: false })).toBe("2");
    expect(formatLength(10, "mm", { unitSuffix: false })).toBe("10");
  });

  it("respects a custom precision", () => {
    expect(formatLength(1, "in", { maxFractionDigits: 2 })).toBe("0.04 in");
    expect(formatLength(1, "in", { maxFractionDigits: 4 })).toBe("0.0394 in");
  });

  it("normalises -0 to 0", () => {
    expect(formatLength(-0, "mm")).toBe("0 mm");
    expect(formatLength(0, "in")).toBe("0 in");
  });
});

describe("fromMmArea / fromMmVolume — squared / cubed factor conversion", () => {
  it("is the identity for mm", () => {
    expect(fromMmArea(1234.5, "mm")).toBe(1234.5);
    expect(fromMmVolume(31391.38, "mm")).toBe(31391.38);
  });

  it("divides area by the square of the length factor", () => {
    // 1 in² ≡ 25.4² mm² = 645.16 mm².
    expect(fromMmArea(645.16, "in")).toBeCloseTo(1, 9);
    // 1 cm² ≡ 100 mm².
    expect(fromMmArea(100, "cm")).toBeCloseTo(1, 9);
  });

  it("divides volume by the cube of the length factor", () => {
    // 1 in³ ≡ 25.4³ mm³ = 16387.064 mm³.
    expect(fromMmVolume(16387.064, "in")).toBeCloseTo(1, 9);
    // 1 cm³ ≡ 1000 mm³.
    expect(fromMmVolume(1000, "cm")).toBeCloseTo(1, 9);
    // The audit's exact case: 31391.38 mm³ under `in` ≈ 1.9156 in³, NOT the raw mm.
    expect(fromMmVolume(31391.38, "in")).toBeCloseTo(1.91562, 4);
  });

  it("labels area/volume with the squared/cubed glyph", () => {
    expect(areaUnitLabel("mm")).toBe("mm²");
    expect(areaUnitLabel("in")).toBe("in²");
    expect(volumeUnitLabel("mm")).toBe("mm³");
    expect(volumeUnitLabel("in")).toBe("in³");
  });
});

describe("parseLength ∘ formatLength round-trip", () => {
  it("recovers a value that formatLength emitted", () => {
    const samples = [0, 1, 10, 25.4, 50.8, 100, 304.8, 0.5, 123.4, -42];
    for (const unit of LENGTH_UNITS) {
      for (const mm of samples) {
        const text = formatLength(mm, unit, { maxFractionDigits: 6 });
        const back = parseLength(text, unit);
        expect(back).not.toBeNull();
        expect(back as number).toBeCloseTo(mm, 3);
      }
    }
  });
});

/**
 * MASS — the same seam, the same rules (docs/design/materials.md §5). The wire
 * is canonical GRAMS forever; the display unit DERIVES from the document's
 * length unit, so there is no second setting and no second conversion path.
 */
describe("MASS_G_PER_UNIT", () => {
  it("uses the exact factors (the pound is exact by definition)", () => {
    expect(MASS_G_PER_UNIT.g).toBe(1);
    expect(MASS_G_PER_UNIT.kg).toBe(1000);
    expect(MASS_G_PER_UNIT.lb).toBe(453.59237);
    expect(fromGrams(453.59237, "lb")).toBe(1);
    expect(fromGrams(1000, "kg")).toBe(1);
    expect(fromGrams(27, "g")).toBe(27);
  });

  it("covers every MassUnit and nothing else", () => {
    expect(Object.keys(MASS_G_PER_UNIT).sort()).toEqual([
      "g",
      "kg",
      "lb",
      "oz",
    ]);
  });
});

describe("massUnitFor — the mass unit derives from the LENGTH unit", () => {
  it("reads pounds in an imperial document, at any size", () => {
    expect(massUnitFor("in", 27)).toBe("lb");
    expect(massUnitFor("ft", 27)).toBe("lb");
    // No g→kg-style promotion in imperial: 12 kg of steel is still lb.
    expect(massUnitFor("in", 12_000)).toBe("lb");
  });

  it("promotes g to kg above 1000 g in a metric document", () => {
    for (const unit of ["mm", "cm", "m"] as const) {
      expect(massUnitFor(unit, 999.9)).toBe("g");
      expect(massUnitFor(unit, 1000)).toBe("kg");
      expect(massUnitFor(unit, 12_000)).toBe("kg");
    }
  });

  it("gives way to the unit the document chose", () => {
    expect(massUnitFor("in", 27, "kg")).toBe("kg");
    expect(massUnitFor("mm", 12_000, "g")).toBe("g");
    expect(formatMass(453.59237, "mm", { massUnit: "oz" })).toBe("16 oz");
  });

  it("uses the magnitude, so a negative never dodges the promotion", () => {
    expect(massUnitFor("mm", -1500)).toBe("kg");
  });
});

describe("formatMass", () => {
  it("reports the golden masses exactly as the kernel measured them", () => {
    // materials.md §8: 10000 mm³ of aluminium 6061 = 27.0 g exactly.
    expect(formatMass(27, "mm")).toBe("27 g");
    // ...and the mixed-material golden's 84.56 g.
    expect(formatMass(84.56, "mm")).toBe("84.56 g");
  });

  it("promotes to kg and converts to lb through the exact factors", () => {
    expect(formatMass(1000, "mm")).toBe("1 kg");
    expect(formatMass(2537.5, "cm")).toBe("2.5375 kg");
    expect(formatMass(453.59237, "in")).toBe("1 lb");
    expect(formatMass(27, "in")).toBe("0.0595 lb");
  });

  it("says 0 g only for a real zero — absence is never routed through here", () => {
    expect(formatMass(0, "mm")).toBe("0 g");
    expect(formatMass(-0, "mm")).toBe("0 g");
  });

  it("omits the suffix and respects a custom precision", () => {
    expect(formatMass(84.56, "mm", { unitSuffix: false })).toBe("84.56");
    expect(formatMass(84.56, "mm", { maxFractionDigits: 1 })).toBe("84.6 g");
  });
});

describe("isPartialLength", () => {
  it("calls the keystrokes on the way to a number PENDING, not invalid", () => {
    for (const pending of ["", "  ", "-", "+", ".", "-.", "+."]) {
      expect(isPartialLength(pending)).toBe(true);
    }
  });

  it("calls a half-typed unit suffix pending", () => {
    // "12 i" is on the way to "12 in"; "3c" to "3cm"; "5f" to "5ft".
    expect(isPartialLength("12 i")).toBe(true);
    expect(isPartialLength("3c")).toBe(true);
    expect(isPartialLength("5f")).toBe(true);
  });

  it("calls a complete length NOT pending — nothing is owed", () => {
    for (const done of ["0", "1.", "-12.5", ".5", "2in", "3.5 cm", "12 m"]) {
      expect(parseLength(done, "mm")).not.toBeNull();
      expect(isPartialLength(done)).toBe(false);
    }
  });

  it("calls a genuine mistake INVALID, so a field can still say so", () => {
    for (const wrong of ["abc", "12 x", "1.2.3", "12mmm", "--1", "1e3"]) {
      expect(parseLength(wrong, "mm")).toBeNull();
      expect(isPartialLength(wrong)).toBe(false);
    }
  });
});

describe("carpenter notation (B7-MIXED-FRACTION, RESEARCH §29)", () => {
  const inches = (text: string, unit: LengthUnit = "in") => {
    const mm = parseLength(text, unit);
    return mm === null ? null : mm / 25.4;
  };

  it("reads every mixed-number form as addition, never subtraction", () => {
    expect(inches("11-15/32")).toBeCloseTo(11.46875, 12);
    expect(inches("11 15/32")).toBeCloseTo(11.46875, 12);
    expect(inches('11 15/32"')).toBeCloseTo(11.46875, 12);
    expect(inches('11 15/32"', "mm")).toBeCloseTo(11.46875, 12);
    expect(inches("11 15/32 in", "mm")).toBeCloseTo(11.46875, 12);
    expect(inches("11-15/32 in", "mm")).toBeCloseTo(11.46875, 12);
    expect(inches('11-15/32"', "mm")).toBeCloseTo(11.46875, 12);
    expect(inches("1-1/2", "ft")).toBeCloseTo(18, 12);
    expect(inches("0-1/2")).toBeCloseTo(0.5, 12);
  });

  it("reads a hyphen as a mixed number only in inches or feet", () => {
    // In a metric reading `100-10/2` is far likelier 95 than 105: it is not
    // a length, so the field refuses it as ambiguous (apps/web expr.ts).
    for (const unit of ["mm", "cm", "m"] as const) {
      expect(parseLength("100-10/2", unit)).toBeNull();
      expect(parseLength("0-1/2", unit)).toBeNull();
      expect(parseLength("11-15/32 mm", "in")).toBeNull();
    }
    // The spaced mixed number has no minus to confuse: it reads in any unit.
    expect(parseLength("11 15/32", "mm")).toBeCloseTo(11.46875, 12);
    // A decimal whole is never a mixed number, in any unit.
    expect(parseLength("11.5-1/2", "in")).toBeNull();
    expect(parseLength("11.5-1/2", "mm")).toBeNull();
  });

  it("reads feet and inches, in inches whatever the document unit", () => {
    expect(inches(`5' 6-1/2"`, "mm")).toBeCloseTo(66.5, 12);
    expect(inches(`5'6"`, "mm")).toBeCloseTo(66, 12);
    expect(inches(`5'-6"`, "mm")).toBeCloseTo(66, 12);
    expect(inches(`5' 6`, "mm")).toBeCloseTo(66, 12);
    expect(inches(`5'`, "mm")).toBeCloseTo(60, 12);
    expect(inches(`-5' 6"`, "mm")).toBeCloseTo(-66, 12);
    expect(inches(`5′ 6″`, "mm")).toBeCloseTo(66, 12);
    expect(parseLength(`5' 6 mm`, "in")).toBeNull();
  });

  it("reads a signed fraction in the document unit", () => {
    expect(inches("-3/4")).toBeCloseTo(-0.75, 12);
    expect(parseLength("3/4", "mm")).toBeCloseTo(0.75, 12);
    expect(inches('15/32"', "mm")).toBeCloseTo(0.46875, 12);
  });

  it("leaves spaced subtraction and formulas to the expression language", () => {
    for (const formula of [
      "11 - 15/32",
      "11 -15/32",
      "11- 15/32",
      "(11-15)/32",
      "wall - 15/32",
      "wall-15/32",
      "2*11-15/32",
      "11-15/0",
      "11 15/0",
    ]) {
      expect(parseLength(formula, "in")).toBeNull();
    }
  });

  it("flags only fraction/mark entries as carpenter notation", () => {
    expect(isCarpenterLength("11-15/32", "in")).toBe(true);
    expect(isCarpenterLength("11-15/32", "mm")).toBe(false);
    expect(isCarpenterLength(`5'6"`, "mm")).toBe(true);
    expect(isCarpenterLength("11.5", "in")).toBe(false);
    expect(isCarpenterLength("2 in", "in")).toBe(false);
    expect(isCarpenterLength("11 - 15/32", "in")).toBe(false);
  });

  it("reads a spelled-out entry back as the text it came from", () => {
    expect(lengthEntryText("11 in + 15 in/32")).toBe('11 15/32"');
    expect(lengthEntryText("11 mm + 15 mm/32")).toBe("11 15/32 mm");
    expect(lengthEntryText("5 ft + 6 in + 1 in/2")).toBe(`5' 6 1/2"`);
    expect(lengthEntryText("5 ft")).toBe("5'");
    expect(lengthEntryText("-3 in/4")).toBe('-3/4"');
    expect(lengthEntryText("-(5 ft + 6 in)")).toBe(`-5' 6"`);
    expect(lengthEntryText("25 mm")).toBe("25 mm");
    for (const formula of ["20-5/2", "H/2", "11 in + 15 mm/32", "2 * 3 mm"]) {
      expect(lengthEntryText(formula)).toBeNull();
    }
  });

  it("spells an entry as an explicit-unit expression of the same value", () => {
    expect(lengthExpression("11-15/32", "in")).toBe("11 in + 15 in/32");
    expect(lengthExpression("11 15/32", "mm")).toBe("11 mm + 15 mm/32");
    expect(lengthExpression(`5' 6-1/2"`, "mm")).toBe("5 ft + 6 in + 1 in/2");
    expect(lengthExpression("-3/4", "in")).toBe("-3 in/4");
    expect(lengthExpression(`-5'6"`, "in")).toBe("-(5 ft + 6 in)");
    expect(lengthExpression("11 - 15/32", "in")).toBeNull();
  });

  it("calls a mixed number on its way pending, but not a whole formula", () => {
    for (const pending of ["11 1", "11-", "11-15/", "11 15/", "5' 6-"]) {
      expect(isPartialLength(pending)).toBe(true);
    }
    for (const formula of ["20-5", "11-15", "11 - 15"]) {
      expect(isPartialLength(formula)).toBe(false);
    }
  });
});

describe("formatAngle", () => {
  it("writes degrees with the sign, trailing zeros trimmed", () => {
    expect(formatAngle(45)).toBe("45\u00b0");
    expect(formatAngle(45.0)).toBe("45\u00b0");
    expect(formatAngle(22.5)).toBe("22.5\u00b0");
  });

  it("writes the bare number for a tag cell, exactly as formatLength does", () => {
    // The tag strip carries the sign once, at its end, so the cell must not
    // repeat it. The option is named the same as formatLength's on purpose:
    // one habit for both, rather than two rules to remember.
    expect(formatAngle(45, { unitSuffix: false })).toBe("45");
    expect(formatLength(45, "mm", { unitSuffix: false })).toBe("45");
  });

  it("normalises -0 rather than printing it", () => {
    expect(formatAngle(-0)).toBe("0\u00b0");
  });

  it("trims to four fraction digits by default, and to fewer on request", () => {
    expect(formatAngle(30.123456)).toBe("30.1235\u00b0");
    expect(formatAngle(30.123456, { maxFractionDigits: 1 })).toBe("30.1\u00b0");
  });

  it("takes NO unit argument, and that is the point", () => {
    // Angles have exactly one display unit in this product: the kernel, the
    // wire and the forms are all degrees. A length genuinely converts (canonical
    // mm to the document's unit) and an angle does not, so a unit parameter here
    // would be a conversion nobody can perform and a chance to get it wrong.
    expect(formatAngle(90)).toBe("90\u00b0");
  });
});

describe("the decimals of a document", () => {
  it("are kept, zeros and all, and never print a negative zero", () => {
    expect(formatLength(50.8, "in", { decimalPlaces: 3 })).toBe("2.000 in");
    expect(formatLength(12.5, "mm", { decimalPlaces: 0 })).toBe("13 mm");
    expect(formatLength(-0.001, "mm", { decimalPlaces: 2 })).toBe("0.00 mm");
    expect(formatMass(27, "mm", { decimalPlaces: 1 })).toBe("27.0 g");
    expect(formatLength(50.8, "in", { decimalPlaces: "auto" })).toBe("2 in");
  });
});
