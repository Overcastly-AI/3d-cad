import { describe, expect, it } from "vitest";

import { valueBreak, valueStampBox } from "./textBreak";

const text = { x: 50, y: 20, angle: 0, value: "100" };
const { w, h } = valueStampBox({ value: "100" });

const dashes = (d: string | undefined) => d?.split(" ").map(Number);

describe("valueBreak", () => {
  it("breaks a dimension line for exactly the width of its figure", () => {
    const d = dashes(valueBreak({ x1: 0, y1: 20, x2: 100, y2: 20 }, text))!;
    expect(d[0]).toBeCloseTo(50 - w / 2, 3);
    expect(d[1]).toBeCloseTo(w, 3);
    expect(d[2]).toBeCloseTo(50 - w / 2, 3);
  });

  it("follows the figure's rotation", () => {
    const d = dashes(
      valueBreak({ x1: 50, y1: -30, x2: 50, y2: 70 }, { ...text, angle: -90 }),
    )!;
    expect(d[1]).toBeCloseTo(w, 3);
  });

  it("stops a leader at the figure it ends in", () => {
    const d = dashes(valueBreak({ x1: 50, y1: 60, x2: 50, y2: 20 }, text))!;
    expect(d[0]).toBeCloseTo(40 - h / 2, 3);
    expect(d[2]).toBeCloseTo(0, 3);
  });

  it("leaves a line that misses the figure whole", () => {
    expect(
      valueBreak({ x1: 0, y1: 30, x2: 100, y2: 30 }, text),
    ).toBeUndefined();
    expect(valueBreak({ x1: 0, y1: 20, x2: 40, y2: 20 }, text)).toBeUndefined();
  });
});
