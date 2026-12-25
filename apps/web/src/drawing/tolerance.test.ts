import { describe, expect, it } from "vitest";

import type { DimensionParams } from "../api/drawings";
import {
  applyDraft,
  decimalsNote,
  draftOf,
  parseDeviation,
  toleranceTypes,
} from "./tolerance";

const linear = (extra: Partial<DimensionParams> = {}): DimensionParams =>
  ({
    type: "linear",
    measurement: { mode: "edge_length" },
    placement: { offset_mm: 12, text_pos: null },
    precision: "auto",
    ...extra,
  }) as unknown as DimensionParams;

describe("the dimension properties form", () => {
  it("never supplies a tolerance value of its own", () => {
    const draft = { ...draftOf(linear(), "mm"), type: "symmetric" as const };
    expect(draft.plusMinus).toBe("");
    expect(applyDraft(linear(), draft)).toMatchObject({
      ok: false,
      field: "plusMinus",
    });
    const fit = { ...draftOf(linear(), "mm"), type: "fit" as const };
    expect(applyDraft(linear(), fit)).toMatchObject({
      ok: false,
      field: "fit",
    });
  });

  it("round-trips every kind of tolerance unchanged", () => {
    const tolerances = [
      { type: "symmetric", plus_minus: 0.005, unit: "in" },
      { type: "deviation", upper: 0.1, lower: -0.05, unit: "mm" },
      { type: "limits", upper: 0, lower: -0.02, unit: "mm" },
      { type: "basic" },
      { type: "reference" },
      { type: "fit", fit: "H7", show: "deviations" },
    ] as const;
    for (const tolerance of tolerances) {
      const stored = linear({ tolerance, prefix: "2X", suffix: "TYP" });
      // On a sheet in the other unit too: a stated number is never converted.
      for (const unit of ["mm", "in"] as const) {
        expect(applyDraft(stored, draftOf(stored, unit))).toEqual({
          ok: true,
          dimension: stored,
        });
      }
    }
  });

  it("types a new tolerance in the sheet's unit, an angle's in degrees", () => {
    expect(draftOf(linear(), "in").unit).toBe("in");
    const angle = { type: "angular", precision: "auto" } as DimensionParams;
    expect(draftOf(angle, "in").unit).toBe("deg");
    expect(toleranceTypes("angular")).not.toContain("fit");
    expect(toleranceTypes("diameter")).toContain("fit");
  });

  it("refuses deviations the wrong way round", () => {
    const draft = {
      ...draftOf(linear(), "mm"),
      type: "deviation" as const,
      upper: "0.05",
      lower: "0.1",
    };
    expect(applyDraft(linear(), draft)).toMatchObject({
      ok: false,
      field: "lower",
    });
  });

  it("clears a tolerance and blank text, and keeps the placement", () => {
    const stored = linear({ tolerance: { type: "basic" }, prefix: "2X" });
    const draft = {
      ...draftOf(stored, "mm"),
      type: "none" as const,
      prefix: " ",
    };
    expect(applyDraft(stored, draft)).toEqual({
      ok: true,
      dimension: linear(),
    });
  });

  it("turns a distance between two points, and only when asked", () => {
    const end = { signature: {} as never, endpoint: "end_a" as const };
    const across: DimensionParams = {
      type: "linear",
      measurement: {
        mode: "point_to_point",
        a: end,
        b: end,
        orientation: "horizontal",
      },
      precision: "auto",
      placement: { offset_mm: 12 },
    };
    const draft = draftOf(across, "mm");
    expect(applyDraft(across, draft)).toEqual({ ok: true, dimension: across });
    const { placement, ...rest } = across;
    expect(placement).toBeDefined();
    expect(applyDraft(across, { ...draft, direction: "vertical" })).toEqual({
      ok: true,
      dimension: {
        ...rest,
        measurement: { ...across.measurement, orientation: "vertical" },
      },
    });
    expect(draftOf(linear(), "mm").direction).toBeNull();
  });

  it("keeps a dimension older than precision printing as first drawn", () => {
    const stored = linear({ precision: null });
    const draft = draftOf(stored, "mm");
    expect(draft.precision).toBe("stored");
    expect(applyDraft(stored, draft)).toEqual({ ok: true, dimension: stored });
  });

  it("says when the tolerance needs more decimals than were chosen", () => {
    const stored = linear({
      precision: 1,
      tolerance: { type: "symmetric", plus_minus: 0.05, unit: "mm" },
    });
    const draft = draftOf(stored, "mm");
    expect(decimalsNote(draft, stored, 2)).toBe(
      "Printed with 2: rounding to 1 would move the tolerance.",
    );
    // Not saved yet, or nothing raised: the rule, without a number.
    const general = "More are printed if rounding would move the tolerance.";
    expect(decimalsNote({ ...draft, precision: "0" }, stored, 2)).toBe(general);
    expect(decimalsNote(draft, stored, null)).toBe(general);
    expect(decimalsNote({ ...draft, precision: "auto" }, stored, 2)).toBeNull();
    expect(decimalsNote({ ...draft, type: "none" }, stored, 2)).toBeNull();
  });

  it("reads the numbers people type", () => {
    expect(parseDeviation(".005")).toBe(0.005);
    expect(parseDeviation("+0.1")).toBe(0.1);
    expect(parseDeviation("0,05")).toBe(0.05);
    expect(parseDeviation("-0")).toBe(0);
    for (const bad of ["", "abc", "1e3", "1.2.3", "-", "0x10"]) {
      expect(parseDeviation(bad)).toBeNull();
    }
  });
});
