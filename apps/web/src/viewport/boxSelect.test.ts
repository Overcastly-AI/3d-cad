import { describe, expect, it } from "vitest";

import { boxMode, polylineTaken, segmentTouches } from "./boxSelect";

const window_ = { x0: 10, y0: 10, x1: 100, y1: 100 };
const crossing = { x0: 100, y0: 10, x1: 10, y1: 100 };

describe("box select — the SolidWorks rule", () => {
  it("left to right is a window, right to left a crossing", () => {
    expect(boxMode(window_)).toBe("window");
    expect(boxMode(crossing)).toBe("crossing");
  });

  it("a window takes only what lies wholly inside", () => {
    expect(polylineTaken([20, 20, 90, 90], window_)).toBe(true);
    expect(polylineTaken([20, 20, 120, 90], window_)).toBe(false);
  });

  it("a crossing also takes what it crosses, even with no vertex inside", () => {
    expect(polylineTaken([20, 20, 120, 90], crossing)).toBe(true);
    // Straight through the box, both ends outside.
    expect(polylineTaken([0, 50, 200, 50], crossing)).toBe(true);
    expect(polylineTaken([0, 0, 200, 0], crossing)).toBe(false);
  });

  it("clips a diagonal that only grazes past the corner", () => {
    const r = { left: 10, top: 10, right: 100, bottom: 100 };
    expect(segmentTouches(r, 0, 30, 30, 0)).toBe(true);
    expect(segmentTouches(r, 0, 15, 15, 0)).toBe(false);
  });
});
