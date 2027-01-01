import { beforeEach, describe, expect, it } from "vitest";

import { DATUM_ORIGIN_ID } from "./datum";
import { liveSize } from "./drawDimensions";
import { placeSized } from "./placeSized";
import { reconcileEditedConstraints } from "./reconcileEdit";
import type { Point2D } from "./plane";
import { useSketchStore } from "./store";
import { previewEntities, type SketchEntity } from "./tools";

const store = useSketchStore.getState;
const aim = (at: Point2D, suppressed = false) =>
  store().aim(at, 0.5, { suppressed, axisLock: false });
const click = (at: Point2D) => store().placeAt(aim(at));
type Line = Extract<SketchEntity, { kind: "line" }>;
type Arc = Extract<SketchEntity, { kind: "arc" }>;
const line = (id: string) => store().entities.find((e) => e.id === id) as Line;
const arc = (id: string) => store().entities.find((e) => e.id === id) as Arc;
const ofKind = (kind: string) =>
  store().constraints.filter((c) => c.kind === kind);
const length = ({ start, end }: Line) =>
  Math.hypot(end.x - start.x, end.y - start.y);

describe("the slot", () => {
  beforeEach(() => {
    store().exit();
    store().begin();
    store().choosePlane("XY");
    store().setTool("slot");
  });

  it("draws two sides and two ends about a center line, as one loop", () => {
    click({ x: 10, y: 20 });
    click({ x: 50, y: 20 });
    expect(store().entities).toHaveLength(0); // two clicks are not a slot yet
    click({ x: 33, y: 25 });
    expect(line("e1")).toMatchObject({
      start: { x: 10, y: 20 },
      end: { x: 50, y: 20 },
      construction: true,
    });
    expect(line("e2")).toMatchObject({
      start: { x: 10, y: 15 },
      end: { x: 50, y: 15 },
      construction: false,
    });
    expect(arc("e3")).toMatchObject({
      center: { x: 50, y: 20 },
      start: { x: 50, y: 15 },
      end: { x: 50, y: 25 },
    });
    expect(line("e4")).toMatchObject({
      start: { x: 50, y: 25 },
      end: { x: 10, y: 25 },
    });
    expect(arc("e5")).toMatchObject({
      center: { x: 10, y: 20 },
      start: { x: 10, y: 25 },
      end: { x: 10, y: 15 },
    });
    // 22 degrees of freedom less 4 x 3, 1 and 2 x 2 leaves 5; the axis is one
    // of them. (`test_sketch_slot.py` counts them in the real solver.)
    expect(ofKind("tangent")).toHaveLength(4);
    expect(ofKind("equal")).toHaveLength(1);
    expect(ofKind("coincident")).toHaveLength(2);
    expect(ofKind("horizontal")).toEqual([
      { kind: "horizontal", entity: "e1" },
    ]);
    expect(store().constraints).toHaveLength(8);
    expect(store().hint).toMatch(/Horizontal inferred/);
    expect(store().tool).toBe("slot");
  });

  it("is the same slot with the width on either side, at any angle", () => {
    for (const side of [1, -1]) {
      store().setTool("slot");
      const before = store().entities.length;
      click({ x: 0, y: 0 });
      click({ x: 30, y: 40 });
      // 5 off the line, square to it.
      store().placeAt(aim({ x: 15 - 4 * side, y: 20 + 3 * side }, true));
      const [center, right, far] = store().entities.slice(before);
      expect(length(center as Line)).toBeCloseTo(50, 9);
      expect(length(right as Line)).toBeCloseTo(50, 9);
      expect((right as Line).start.x).toBeCloseTo(4, 9);
      expect((right as Line).start.y).toBeCloseTo(-3, 9);
      expect((far as Arc).end.x).toBeCloseTo(26, 9);
      expect((far as Arc).end.y).toBeCloseTo(43, 9);
      store().undo();
    }
    expect(ofKind("horizontal")).toHaveLength(0);
  });

  it("takes length and angle, then width, and dimensions each", () => {
    click({ x: 0, y: 0 });
    aim({ x: 20, y: 7 });
    placeSized({ length: 40, angle: 30 }, { length: "L" });
    expect(store().pending).toHaveLength(2);
    expect(store().entities).toHaveLength(0);
    aim({ x: 5, y: 15 });
    placeSized({ width: 12 }, {});
    expect(length(line("e1"))).toBeCloseTo(40, 9);
    expect(line("e1").end.y).toBeCloseTo(20, 9);
    expect(ofKind("distance")).toEqual([
      { kind: "distance", entity: "e1", value_mm: 40, expression: "L" },
    ]);
    expect(ofKind("angle")).toMatchObject([{ b: "e1", value_deg: 30 }]);
    expect(ofKind("point_line_distance")).toEqual([
      {
        kind: "point_line_distance",
        point: { entity: "e4", point: "start" },
        line: "e2",
        value_mm: 12,
      },
    ]);
    // The first center took the origin its click snapped to.
    expect(ofKind("coincident")).toContainEqual({
      kind: "coincident",
      a: { entity: "e1", point: "start" },
      b: { entity: DATUM_ORIGIN_ID, point: "position" },
    });
    expect(store().drawDimension).toBeNull();
    store().undo();
    expect(store().entities).toHaveLength(0);
    expect(store().constraints).toHaveLength(0);
  });

  it("a typed 0 or 90 is Horizontal or Vertical, not an angle", () => {
    click({ x: 5, y: 5 });
    aim({ x: 9, y: 30 });
    placeSized({ length: 25, angle: 90 }, {});
    placeSized({ width: 8 }, {});
    expect(ofKind("vertical")).toEqual([{ kind: "vertical", entity: "e1" }]);
    expect(ofKind("angle")).toHaveLength(0);
  });

  it("keeps a typed length when the width is clicked, and asks for the rest", () => {
    click({ x: 5, y: 5 });
    aim({ x: 30, y: 5 });
    placeSized({ length: 40 }, {});
    click({ x: 20, y: 10 });
    expect(ofKind("distance")).toHaveLength(1);
    expect(ofKind("horizontal")).toHaveLength(1);
    expect(store().drawDimension?.fields.map((f) => f.key)).toEqual([
      "width",
      "angle",
    ]);
    // Typed on the finished slot: still one step to undo.
    store().commitDrawDimensions({ width: 6 }, {});
    expect(arc("e3").start).toEqual({ x: 45, y: 2 });
    expect(line("e1").end).toEqual({ x: 45, y: 5 });
    store().undo();
    expect(store().entities).toHaveLength(0);
  });

  it("resizes a clicked slot about its first center", () => {
    click({ x: 5, y: 5 });
    click({ x: 30, y: 5 });
    click({ x: 20, y: 10 });
    store().commitDrawDimensions({ length: 50 }, {});
    expect(line("e1").end).toEqual({ x: 55, y: 5 });
    expect(arc("e3").center).toEqual({ x: 55, y: 5 });
    expect(arc("e3").start).toEqual({ x: 55, y: 0 });
  });

  it("the width joins nothing, and two drawn centers need no axis", () => {
    store().setTool("line");
    store().placeAt(aim({ x: 10, y: 10 }));
    store().placeAt(aim({ x: 40, y: 10 }), false);
    store().dismissDrawDimensions();
    store().setTool("point");
    click({ x: 40, y: 15 });
    store().setTool("slot");
    const before = store().constraints.length;
    click({ x: 10, y: 10 });
    click({ x: 40, y: 10 });
    click({ x: 40, y: 15 }); // right on the point
    const added = store().constraints.slice(before);
    expect(added.map((c) => c.kind).sort()).toEqual([
      ...Array<string>(4).fill("coincident"), // two ties, two centers
      "equal",
      ...Array<string>(4).fill("tangent"),
    ]);
  });

  it("refuses a slot of no length or no width, and Escape drops it", () => {
    click({ x: 10, y: 10 });
    click({ x: 10, y: 10 });
    expect(store().pending).toHaveLength(1);
    click({ x: 30, y: 10 });
    click({ x: 20, y: 10 });
    expect(store().pending).toHaveLength(2);
    store().escape();
    expect(store().pending).toHaveLength(0);
    expect(store().tool).toBe("slot");
    store().escape();
    expect(store().tool).toBe("select");
    expect(store().entities).toHaveLength(0);
  });

  it("previews the center line, then the slot, with a box for each", () => {
    const a = { x: 0, y: 0 };
    const b = { x: 30, y: 0 };
    expect(previewEntities("slot", [a], b)).toHaveLength(1);
    expect(previewEntities("slot", [a, b], { x: 4, y: -6 })).toHaveLength(5);
    const keys = (pending: Point2D[], cursor: Point2D) =>
      liveSize("slot", pending, cursor)?.fields.map((f) => [f.key, f.measured]);
    expect(keys([a], b)).toEqual([
      ["length", 30],
      ["angle", 0],
    ]);
    expect(keys([a, b], { x: 4, y: -6 })).toEqual([["width", 12]]);
    expect(liveSize("rect", [a, b], b)).toBeNull();
  });

  it("a trimmed side lets go of the end it lost and keeps the rest", () => {
    click({ x: 10, y: 20 });
    click({ x: 50, y: 20 });
    click({ x: 33, y: 25 });
    const before = store().entities;
    const after = before.map((e) =>
      e.id === "e2" ? { ...(e as Line), end: { x: 30, y: 15 } } : e,
    );
    const { constraints, removed } = reconcileEditedConstraints(
      store().constraints,
      before,
      after,
      "e2",
    );
    expect(removed).toBe(1);
    expect(constraints.filter((c) => c.kind === "tangent")).toHaveLength(3);
  });

  it("an end typed elsewhere takes its arc and center line together", () => {
    click({ x: 10, y: 20 });
    click({ x: 50, y: 20 });
    click({ x: 33, y: 25 });
    const to = { x: 60, y: 30 };
    store().openPointEntry(to, { entity: "e3", point: "center" });
    store().commitPointEntry(to);
    expect(arc("e3").center).toEqual(to);
    expect(line("e1").end).toEqual(to);
    expect(line("e1").start).toEqual({ x: 10, y: 20 });
  });
});
