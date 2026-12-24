import { describe, expect, it } from "vitest";

import type { ComposedSheet } from "../api/drawings";
import { printGapReason } from "./printGaps";

const sheet = (views: { failed: boolean; dims: ("measured" | "error")[] }[]) =>
  ({
    views: views.map((v) => ({
      failed: v.failed,
      dimensions: v.dims.map((kind) => ({ kind })),
    })),
  }) as unknown as ComposedSheet;

describe("printGapReason", () => {
  it("is silent when the whole sheet prints", () => {
    expect(printGapReason(undefined)).toBeNull();
    expect(
      printGapReason(sheet([{ failed: false, dims: ["measured"] }])),
    ).toBeNull();
  });

  it("counts lost dimensions and failed views", () => {
    expect(
      printGapReason(sheet([{ failed: false, dims: ["error", "measured"] }])),
    ).toBe("1 dimension cannot be drawn.");
    expect(
      printGapReason(
        sheet([
          { failed: false, dims: ["error", "error"] },
          { failed: true, dims: [] },
        ]),
      ),
    ).toBe("2 dimensions and 1 view cannot be drawn.");
  });
});
