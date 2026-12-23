import { describe, expect, it } from "vitest";

import type { PreviewEdge } from "../api/edgePreview";
import type { EdgeSignature } from "../api/parts";
import { edgesInWords, pickedEdgeName, pickFacts } from "./edgeNames";

const signature = (curve: EdgeSignature["curve"], length_mm: number) =>
  ({ curve, length_mm }) as EdgeSignature;

describe("pickedEdgeName", () => {
  it("says the viewport's number, the length and the corner", () => {
    expect(pickedEdgeName(signature("line", 42), 2, "concave", "mm")).toBe(
      "Edge 3 · 42 mm · concave",
    );
    expect(pickedEdgeName(signature("circle", 10), 0, "convex", "mm")).toBe(
      "Edge 1 · arc 10 mm · convex",
    );
  });

  it("leaves out what is not known yet", () => {
    expect(
      pickedEdgeName(signature("line", 42), undefined, undefined, "mm"),
    ).toBe("Edge · 42 mm");
  });
});

describe("pickFacts", () => {
  it("counts the tangent edges each pick brings", () => {
    const edge = (index: number, pick: number, is_pick: boolean) =>
      ({ index, pick, is_pick, corner: "convex" }) as PreviewEdge;
    const facts = pickFacts([
      edge(1, 0, false),
      edge(2, 0, true),
      edge(3, 0, false),
      edge(9, 1, true),
    ]);
    expect(facts.get(0)).toEqual({ corner: "convex", tangent: 2 });
    expect(facts.get(1)?.tangent).toBe(0);
  });
});

it("edgesInWords lists numbers once", () => {
  expect(edgesInWords(["Edge 3"])).toBe("Edge 3");
  expect(edgesInWords(["Edge 3", "Edge 7", "Edge 9"])).toBe("Edges 3, 7 and 9");
});
