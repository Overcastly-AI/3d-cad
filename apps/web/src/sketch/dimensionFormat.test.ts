import { expect, it } from "vitest";

import { formatDimensionLabel, formatSketchLength } from "./dimensionFormat";

it("writes a label at the document's decimals, and an angle as it was", () => {
  expect(formatDimensionLabel("distance", 25.4, false, "in", 3)).toBe("1.000");
  expect(formatDimensionLabel("diameter", 12.5, true, "mm", 2)).toBe(
    "(⌀12.50)",
  );
  expect(formatDimensionLabel("angle", 30.5, false, "mm", 3)).toBe("30.5°");
  expect(formatDimensionLabel("distance", 40, false, "mm")).toBe("40");
});

it("leaves the text of a cell that can be edited alone", () => {
  expect(formatSketchLength(12.345, "mm")).toBe("12.35");
  expect(formatSketchLength(25.4, "in")).toBe("1");
});
