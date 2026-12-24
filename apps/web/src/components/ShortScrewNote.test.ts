import { expect, it } from "vitest";

import { shortBy } from "./ShortScrewNote";

it("never says a screw is zero short", () => {
  expect(shortBy(0.4, "mm")).toBe("0.4 mm");
  expect(shortBy(10.2, "in")).toBe("0.4 in");
  expect(shortBy(0.05, "in")).toBe("0.002 in");
  for (const unit of ["mm", "cm", "m", "in", "ft"] as const) {
    expect(parseFloat(shortBy(0.011, unit))).toBeGreaterThan(0);
  }
});
