import { describe, expect, it } from "vitest";

import type { PreviewEdge } from "../api/edgePreview";
import type { EdgeSignature } from "../api/parts";
import {
  blendFailureText,
  edgesInWords,
  pickedEdgeName,
  pickFacts,
} from "./edgeNames";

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

describe("blendFailureText", () => {
  const context = {
    picked: ["Edge 78"],
    of: 9,
    chamfer: false,
    unit: "mm" as const,
  };
  const fit = {
    message: "raw",
    edges: [77],
    sizeMm: 1.5,
    sizeFit: "too_large",
  } as const;

  it("says what does not fit, where, and what to try", () => {
    expect(blendFailureText(fit, context)).toBe(
      "The 1.5 mm radius doesn't fit next to edge 78. Try a smaller radius.",
    );
    expect(
      blendFailureText(fit, {
        ...context,
        picked: ["Edge 3", "Edge 7"],
        chamfer: true,
      }),
    ).toBe(
      "The 1.5 mm distance doesn't fit next to edges 3 and 7. Try a smaller distance.",
    );
  });

  it("promises nothing when the size may not be why", () => {
    expect(blendFailureText({ ...fit, sizeFit: "unsure" }, context)).toBe(
      "The 1.5 mm radius may not fit next to edge 78. Try a smaller radius or other edges.",
    );
  });

  it("blames no single edge when they only fail together", () => {
    const together = { ...fit, together: true };
    const two = { ...context, picked: ["Edge 3", "Edge 7"] };
    expect(blendFailureText(together, two)).toBe(
      "Edges 3 and 7 don't fit together at the 1.5 mm radius. Try a smaller radius.",
    );
    expect(blendFailureText({ ...together, sizeFit: "unsure" }, two)).toBe(
      "Edges 3 and 7 may not fit together at the 1.5 mm radius. Try a smaller radius or other edges.",
    );
    expect(blendFailureText({ ...together, sizeFit: "unrelated" }, two)).toBe(
      "Edges 3 and 7 cannot be rounded together. raw",
    );
  });

  it("counts a rule's edges, and keeps other reasons as they are", () => {
    expect(blendFailureText(fit, { ...context, picked: [] })).toContain(
      "next to 1 of the 9 edges (marked in the view).",
    );
    expect(
      blendFailureText({ message: "It turns.", edges: [77] }, context),
    ).toBe("Edge 78 cannot be rounded. It turns.");
    expect(blendFailureText({ message: "Busy.", edges: [] }, context)).toBe(
      "Busy.",
    );
  });
});
