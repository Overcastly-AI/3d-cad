import { describe, expect, it } from "vitest";

import { markYields } from "./pickAim";

const mark = { point: false, covered: false, px: 0 };

describe("when a mark gives the click back to the model", () => {
  it("keeps it when the command could use nothing there", () => {
    expect(markYields({ ...mark, px: 11, covered: true }, null)).toBe(false);
  });

  it("yields to an edge the pointer is exactly on (the Ø30 shoulder)", () => {
    expect(markYields({ ...mark, px: 7 }, { kind: "edge", px: 0 })).toBe(true);
    // At the mark's own centre the mark is what was aimed at.
    expect(markYields({ ...mark, px: 1 }, { kind: "edge", px: 2 })).toBe(false);
    // An edge no nearer than the mark is not a better answer.
    expect(markYields({ ...mark, px: 7 }, { kind: "edge", px: 9 })).toBe(false);
  });

  it("gives the face everything outside the drawn glyph", () => {
    expect(markYields({ ...mark, px: 10 }, { kind: "face" })).toBe(true);
    expect(markYields({ ...mark, px: 5 }, { kind: "face" })).toBe(false);
  });

  it("keeps a visible point's glyph, though its own edges run through it", () => {
    const point = { ...mark, point: true, px: 6 };
    expect(markYields(point, { kind: "edge", px: 0 })).toBe(false);
    expect(markYields({ ...point, px: 10 }, { kind: "edge", px: 0 })).toBe(
      true,
    );
  });

  it("never lets a mark behind the model take what is in front of it", () => {
    const hidden = { ...mark, point: true, covered: true };
    expect(markYields(hidden, { kind: "face" })).toBe(true);
    expect(markYields(hidden, { kind: "edge", px: 8 })).toBe(true);
  });
});
