import { describe, expect, it } from "vitest";

import type {
  ComposedView,
  EdgeSignature,
  ProjectedViewEdge,
} from "../api/drawings";
import {
  acrossView,
  centreAt,
  nextSectionLabel,
  parentAt,
  sheetToModel,
  squareTo,
  viewFrame,
  viewRect,
} from "./sectionLine";

const sig = {
  curve: "circle",
  end_a: { x: 0, y: 0, z: 0 },
  end_b: { x: 0, y: 0, z: 0 },
  midpoint: { x: 0, y: 0, z: 0 },
  length_mm: 1,
  subshape_type: "edge",
} as unknown as EdgeSignature;

// A 100 x 60 front view at 1:2 whose projected centre (0, 0) sits at sheet
// (200, 150): to_svg(p) = (200 + p.x, 150 - p.y) on the SCALED projection.
const view = {
  projection: "front",
  anchor: { x_mm: 200, y_mm: 150 },
  edges: [
    { kind: "line", x1: 175, y1: 165, x2: 225, y2: 165, visible: true },
    { kind: "line", x1: 225, y1: 135, x2: 175, y2: 135, visible: true },
    { kind: "circle", cx: 210, cy: 150, r: 3, visible: true },
  ],
  centre_marks: [{ cx: 210, cy: 150, r: 3, edge_index: 2, lines: [] }],
} as unknown as ComposedView;

const evalEdges = [
  { primitive: "line", start: { x_mm: -25, y_mm: -15 } },
  { primitive: "line", start: { x_mm: 25, y_mm: 15 } },
  { primitive: "circle", center: { x_mm: 10, y_mm: 0 }, source_edge: sig },
] as unknown as ProjectedViewEdge[];

describe("section line", () => {
  it("recovers the view's sheet map and converts to model mm", () => {
    const frame = viewFrame(view, evalEdges);
    expect(frame).toEqual({ ox: 200, oy: 150 });
    // Sheet (210, 140) is projected (10, 10) at 1:2 = model (20, 20).
    expect(sheetToModel(frame!, 0.5, { x: 210, y: 140 })).toEqual({
      x_mm: 20,
      y_mm: 20,
    });
  });

  it("picks the parent view under the click, with a margin", () => {
    expect(parentAt([view], { x: 172, y: 150 })?.projection).toBe("front");
    expect(parentAt([view], { x: 100, y: 150 })).toBeNull();
  });

  it("snaps a click inside a hole to its centre and keeps the rim", () => {
    const snap = centreAt(view, evalEdges, { x: 211, y: 151 });
    expect(snap?.at).toEqual({ x: 210, y: 150 });
    expect(snap?.rim).toBe(sig);
    expect(centreAt(view, evalEdges, { x: 190, y: 150 })).toBeNull();
  });

  it("squares the line and runs it across the view", () => {
    expect(squareTo({ x: 210, y: 150 }, { x: 260, y: 155 })).toEqual({
      x: 260,
      y: 150,
    });
    expect(squareTo({ x: 210, y: 150 }, { x: 212, y: 100 })).toEqual({
      x: 210,
      y: 100,
    });
    const rect = viewRect(view)!;
    expect(acrossView({ x: 210, y: 150 }, { x: 212, y: 100 }, rect)).toEqual({
      a: { x: 210, y: 169 },
      b: { x: 210, y: 131 },
    });
  });

  it("takes the next free letter, skipping I, O and Q", () => {
    expect(nextSectionLabel([])).toBe("A");
    expect(nextSectionLabel(["A", "B"])).toBe("C");
    expect(nextSectionLabel(["A", "B", "C", "D", "E", "F", "G", "H"])).toBe(
      "J",
    );
  });

  it("goes on past Z with AA, AB, AC, never repeating a letter", () => {
    const taken: string[] = [];
    for (let i = 0; i < 50; i += 1) taken.push(nextSectionLabel(taken));
    expect(new Set(taken).size).toBe(50);
    expect(taken.slice(21, 27)).toEqual(["Y", "Z", "AA", "AB", "AC", "AD"]);
    expect(taken[46]).toBe("BA");
    expect(taken.join("")).not.toMatch(/[IOQ]/);
  });
});
