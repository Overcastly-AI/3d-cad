import { describe, expect, it } from "vitest";

import type { EdgeSignature } from "../api/drawings";
import { nearestEdge } from "./edgePick";
import type { SvgEdge } from "./layout";

const SIG = {} as EdgeSignature;
const pick = {
  dimensionable: true,
  sourceEdge: SIG,
  edgeRole: "body",
} as const;

const circle = (r: number, visible = true): SvgEdge => ({
  kind: "circle",
  cx: 50,
  cy: 50,
  r,
  visible,
  edgePrimitive: "circle",
  ...pick,
});
const line = (y: number, visible = true): SvgEdge => ({
  kind: "line",
  x1: 0,
  y1: y,
  x2: 100,
  y2: y,
  visible,
  edgePrimitive: "line",
  ...pick,
});

describe("nearestEdge", () => {
  // The benchmark bracket: a Ø14 bore in a Ø30 boss, at 1:1.
  it("picks the inner or the outer of two concentric circles, in any draw order", () => {
    for (const edges of [
      [circle(7), circle(15)],
      [circle(15), circle(7)],
    ]) {
      const inner = edges[nearestEdge(edges, { x: 57.4, y: 50 })!];
      const outer = edges[nearestEdge(edges, { x: 50, y: 64.6 })!];
      expect(inner).toMatchObject({ r: 7 });
      expect(outer).toMatchObject({ r: 15 });
    }
  });

  it("picks the nearer of two circles whose hit regions overlap", () => {
    const edges = [circle(5), circle(6)];
    expect(nearestEdge(edges, { x: 55.3, y: 50 })).toBe(0);
    expect(nearestEdge(edges, { x: 55.7, y: 50 })).toBe(1);
  });

  it("picks nothing in the open middle of a disc", () => {
    expect(nearestEdge([circle(7), circle(15)], { x: 61, y: 50 })).toBeNull();
  });

  it("gives a visible edge the spot it shares with a hidden one", () => {
    const edges = [line(10, false), line(10.2, true)];
    // The hidden one is nearer by a fraction of a pixel, and still loses.
    expect(nearestEdge(edges, { x: 50, y: 10 })).toBe(1);
    expect(nearestEdge([...edges].reverse(), { x: 50, y: 10 })).toBe(0);
  });

  it("still picks a hidden edge the pointer is clearly on", () => {
    expect(
      nearestEdge([line(10, false), line(11, true)], { x: 50, y: 10 }),
    ).toBe(0);
  });

  it("measures to the segment, not to the infinite line", () => {
    expect(nearestEdge([line(10)], { x: 104, y: 10 })).toBeNull();
  });

  it("never lets an edge that cannot be dimensioned shadow one that can", () => {
    const dead: SvgEdge = { ...line(10), dimensionable: false };
    expect(nearestEdge([dead, line(10.5)], { x: 50, y: 10 })).toBe(1);
  });

  it("measures a polyline by its nearest segment", () => {
    const poly: SvgEdge = {
      kind: "polyline",
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      visible: true,
      edgePrimitive: "arc",
      ...pick,
    };
    expect(nearestEdge([poly], { x: 10.5, y: 5 })).toBe(0);
    expect(nearestEdge([poly], { x: 5, y: 5 })).toBeNull();
  });
});
