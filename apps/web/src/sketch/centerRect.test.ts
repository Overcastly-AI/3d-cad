import { beforeEach, describe, expect, it } from "vitest";

import { reconcileCornerConstraints } from "./cornerConstraints";
import { DATUM_ORIGIN_ID } from "./datum";
import { placeSized } from "./placeSized";
import type { Point2D } from "./plane";
import { useSketchStore } from "./store";
import type { SketchEntity } from "./tools";

const store = useSketchStore.getState;
const aim = (at: Point2D) =>
  store().aim(at, 0.5, { suppressed: false, axisLock: false });
const click = (at: Point2D) => store().placeAt(aim(at));
type Line = Extract<SketchEntity, { kind: "line" }>;
const line = (id: string) => store().entities.find((e) => e.id === id) as Line;
const ofKind = (kind: string) =>
  store().constraints.filter((c) => c.kind === kind);

describe("the centre rectangle", () => {
  beforeEach(() => {
    store().exit();
    store().begin();
    store().choosePlane("XY");
    store().setTool("center_rect");
  });

  it("draws four sides about the first click, tied to a centre point", () => {
    click({ x: 10, y: 5 });
    click({ x: 40, y: 20 });
    expect(line("e1")).toMatchObject({
      start: { x: -20, y: -10 },
      end: { x: 40, y: -10 },
      construction: false,
    });
    expect(line("e2").end).toEqual({ x: 40, y: 20 });
    expect(line("e5")).toMatchObject({
      start: { x: -20, y: -10 },
      end: { x: 40, y: 20 },
      construction: true,
    });
    expect(store().entities[6]).toMatchObject({
      id: "e7",
      kind: "point",
      position: { x: 10, y: 5 },
      construction: true,
    });
    // 4 lines + 2 diagonals + a point = 26 degrees of freedom, less these 22.
    expect(ofKind("coincident")).toHaveLength(8);
    expect(ofKind("midpoint")).toEqual([
      {
        kind: "midpoint",
        point: { entity: "e7", point: "position" },
        line: "e5",
      },
    ]);
    expect(ofKind("horizontal")).toHaveLength(2);
    expect(ofKind("vertical")).toHaveLength(2);
  });

  it("offers full sizes, and typed ones grow about the centre", () => {
    click({ x: 0, y: 0 });
    aim({ x: 30, y: -12 });
    placeSized({ width: 80, height: 50 }, {});
    expect(line("e1")).toMatchObject({
      start: { x: -40, y: -25 },
      end: { x: 40, y: -25 },
    });
    expect(line("e6")).toMatchObject({
      start: { x: -40, y: 25 },
      end: { x: 40, y: -25 },
    });
    expect(ofKind("distance")).toEqual([
      { kind: "distance", entity: "e1", value_mm: 80 },
      { kind: "distance", entity: "e2", value_mm: 50 },
    ]);
    // The centre took the origin the first click snapped to.
    expect(store().constraints).toContainEqual({
      kind: "coincident",
      a: { entity: "e7", point: "position" },
      b: { entity: DATUM_ORIGIN_ID, point: "position" },
    });
  });

  it("a thin one's diagonals are never read as horizontal lines", () => {
    click({ x: 0, y: 0 });
    click({ x: 100, y: 1 });
    expect(ofKind("horizontal")).toHaveLength(2);
  });

  it("a rounded corner keeps its diagonal, on the virtual sharp", () => {
    click({ x: 0, y: 0 });
    click({ x: 40, y: 25 });
    const before = store().entities;
    // Top right by R5: right (e2) loses its end, top (e3) its start.
    const after: SketchEntity[] = [
      ...before.map((e) =>
        e.id === "e2"
          ? ({ ...e, end: { x: 40, y: 20 } } as SketchEntity)
          : e.id === "e3"
            ? ({ ...e, start: { x: 35, y: 25 } } as SketchEntity)
            : e,
      ),
      {
        id: "a1",
        kind: "arc",
        center: { x: 35, y: 20 },
        start: { x: 40, y: 20 },
        end: { x: 35, y: 25 },
        construction: false,
      },
    ];
    const { constraints } = reconcileCornerConstraints(
      store().constraints,
      before,
      after,
      { op: "fillet", a: "e2", b: "e3", value: 5 },
    );
    expect(constraints).toContainEqual({
      kind: "coincident",
      a: { entity: "e5", point: "end" },
      b: { entity: "e3", point: "start" },
      b_sharp: "e2",
    });
    expect(constraints.filter((c) => c.kind === "midpoint")).toHaveLength(1);
  });
});
