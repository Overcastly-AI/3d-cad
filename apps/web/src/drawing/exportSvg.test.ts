import { describe, expect, it } from "vitest";

import { sanitizeDrawingFilename, saysNotComplete } from "./exportSvg";

describe("sanitizeDrawingFilename", () => {
  it("slugifies a drawing name into a safe lower-case basename", () => {
    expect(sanitizeDrawingFilename("Plate — dimensions")).toBe(
      "plate-dimensions",
    );
    expect(sanitizeDrawingFilename("Bracket v2")).toBe("bracket-v2");
    expect(sanitizeDrawingFilename("  Housing  ")).toBe("housing");
  });

  it("collapses runs of punctuation/whitespace and trims edge hyphens", () => {
    expect(sanitizeDrawingFilename("A / B \\ C")).toBe("a-b-c");
    expect(sanitizeDrawingFilename("--weird--name--")).toBe("weird-name");
    expect(sanitizeDrawingFilename("Ø10 hole")).toBe("10-hole");
  });

  it("falls back to 'drawing' when nothing usable remains", () => {
    expect(sanitizeDrawingFilename("")).toBe("drawing");
    expect(sanitizeDrawingFilename("   ")).toBe("drawing");
    expect(sanitizeDrawingFilename("———")).toBe("drawing");
  });
});

describe("saysNotComplete", () => {
  it("reads the line geometry prints on an incomplete sheet", () => {
    expect(saysNotComplete(undefined)).toBe(false);
    expect(saysNotComplete([{ text: "Deburr all edges" }])).toBe(false);
    expect(
      saysNotComplete([{ text: "NOT COMPLETE: Pin has no body, so …" }]),
    ).toBe(true);
  });
});
