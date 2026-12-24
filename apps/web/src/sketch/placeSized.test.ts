/**
 * BENCH-12 shaft note 1 and 2: a typed line chain is typed in ONE vocabulary.
 * After the chain's first point, every segment takes length and angle (the
 * angle from the X axis for the first segment, from the segment before it
 * for the rest), and a segment typed along an axis is Horizontal / Vertical.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { pointEntryOpening } from "./pointEntry";
import { placeSized } from "./placeSized";
import type { Point2D } from "./plane";
import { useSketchStore } from "./store";
import type { SketchEntity } from "./tools";

const store = useSketchStore.getState;

const click = (at: Point2D) =>
  store().placeAt(store().aim(at, 0.5, { suppressed: false, axisLock: false }));

/** The pointer resting at `at`, without a click. */
const hover = (at: Point2D) =>
  store().aim(at, 0.5, { suppressed: false, axisLock: false });

const lines = () =>
  store().entities.filter(
    (e): e is Extract<SketchEntity, { kind: "line" }> => e.kind === "line",
  );

const axisOf = (id: string) =>
  store()
    .constraints.filter(
      (c) =>
        (c.kind === "horizontal" || c.kind === "vertical") && c.entity === id,
    )
    .map((c) => c.kind);

describe("typed line segments after the first point", () => {
  beforeEach(() => {
    store().exit();
    store().begin();
    store().choosePlane("XY");
    store().setTool("line");
    useSketchStore.setState({ snapEnabled: true });
  });

  it("never opens absolute X / Y once the chain has a point", () => {
    click({ x: 0, y: 0 });
    expect(pointEntryOpening(store())).toBeNull();
  });

  it("a length alone, aimed along an axis, is Horizontal (LINE-AXIS-SNAP)", () => {
    useSketchStore.setState({ snapEnabled: false });
    click({ x: 0, y: 0 });
    // Under a degree off: what used to be left slanted with no relation.
    hover({ x: 80, y: 1.1 });
    placeSized({ length: 62.5 }, {});
    const [a] = lines();
    expect(a?.end).toEqual({ x: 62.5, y: 0 });
    expect(axisOf(a?.id ?? "")).toEqual(["horizontal"]);
    // A real slope stays one, and claims nothing.
    hover({ x: 80, y: 30 });
    placeSized({ length: 10 }, {});
    expect(axisOf(lines()[1]?.id ?? "")).toEqual([]);
  });

  it("a click keeps its grid point, however flat the line", () => {
    click({ x: 0, y: 0 });
    click({ x: 200, y: 5 });
    const [a] = lines();
    expect(a?.end).toEqual({ x: 200, y: 5 });
    expect(axisOf(a?.id ?? "")).toEqual([]);
    // Exactly level still says so.
    click({ x: 260, y: 5 });
    expect(axisOf(lines()[1]?.id ?? "")).toEqual(["horizontal"]);
  });

  it("types a staircase as length and angle, each segment relative", () => {
    click({ x: 0, y: 0 });
    // First segment: 10 at 90° from the X axis, the pointer above.
    hover({ x: 1, y: 7 });
    placeSized({ length: 10, angle: 90 }, {});
    // Second: 15 at 90° to the first, toward the pointer on the right.
    hover({ x: 9, y: 11 });
    placeSized({ length: 15, angle: 90 }, {});
    // Third: 4 at 90° to the second, toward the pointer below.
    hover({ x: 15.5, y: 5 });
    placeSized({ length: 4, angle: 90 }, {});

    const [a, b, c] = lines();
    expect(lines()).toHaveLength(3);
    expect(a?.start).toEqual({ x: 0, y: 0 });
    expect(a?.end.x).toBeCloseTo(0, 9);
    expect(a?.end.y).toBeCloseTo(10, 9);
    expect(b?.end.x).toBeCloseTo(15, 9);
    expect(b?.end.y).toBeCloseTo(10, 9);
    expect(c?.end.x).toBeCloseTo(15, 9);
    expect(c?.end.y).toBeCloseTo(6, 9);
    // Each typed along an axis says so, and records no angle dimension.
    expect(axisOf(a!.id)).toEqual(["vertical"]);
    expect(axisOf(b!.id)).toEqual(["horizontal"]);
    expect(axisOf(c!.id)).toEqual(["vertical"]);
    expect(store().constraints.some((k) => k.kind === "angle")).toBe(false);
    // The lengths are dimensions, and the chain is joined.
    const lengths = store()
      .constraints.filter((k) => k.kind === "distance")
      .map((k) => (k.kind === "distance" ? k.value_mm : 0));
    expect(lengths).toEqual([10, 15, 4]);
    expect(store().pending).toHaveLength(1);
  });

  it("takes 0 as horizontal, and keeps a slanted angle as a dimension", () => {
    click({ x: 0, y: 0 });
    hover({ x: 6, y: 1 });
    placeSized({ length: 20, angle: 0 }, {});
    hover({ x: 30, y: 8 });
    placeSized({ length: 10, angle: 135 }, {});
    const [a, b] = lines();
    expect(a?.end).toEqual({ x: 20, y: 0 });
    expect(axisOf(a!.id)).toEqual(["horizontal"]);
    expect(axisOf(b!.id)).toEqual([]);
    expect(b?.end.x).toBeCloseTo(20 + 10 * Math.SQRT1_2, 9);
    expect(b?.end.y).toBeCloseTo(10 * Math.SQRT1_2, 9);
    expect(
      store().constraints.some(
        (k) => k.kind === "angle" && k.a === a!.id && k.value_deg === 135,
      ),
    ).toBe(true);
  });
});

describe("a typed closed profile", () => {
  beforeEach(() => {
    store().exit();
    store().begin();
    store().choosePlane("XY");
    store().setTool("line");
  });

  it("closes onto its first corner with a coincident, and ends the chain", () => {
    click({ x: 10, y: 0 });
    for (let side = 0; side < 4; side++)
      placeSized({ length: 20, angle: 90 }, {});
    expect(lines()).toHaveLength(4);
    expect(store().pending).toHaveLength(0);
    expect(
      store().constraints.filter((c) => c.kind === "coincident"),
    ).toHaveLength(4);
  });

  it("four sides of 20 solve with no redundancy: the closing side is undimensioned (TYPED-RECT-OVERCONSTRAINED)", () => {
    click({ x: 10, y: 0 });
    for (let side = 0; side < 4; side++)
      placeSized({ length: 20, angle: 90 }, {});
    const [a, b, c, d] = lines();
    const { constraints } = store();
    const on = (id: string) =>
      constraints
        .filter((k) => k.kind !== "coincident")
        .filter(
          (k) =>
            ("entity" in k && k.entity === id) ||
            (k.kind === "angle" && (k.a === id || k.b === id)),
        )
        .map((k) => k.kind)
        .sort();
    // Three sides carry their length and their direction...
    for (const side of [a, b, c]) {
      expect(on(side!.id)).toEqual(["distance", expect.any(String)]);
    }
    // ...and the closing side carries neither: the coincident fixes it.
    expect(on(d!.id)).toEqual([]);
    // Counted: 4 lines x 4 = 16 unknowns; 4 corners x 2 + 3 sides x 2 = 14
    // equations, every one independent, so 2 DOF (the square's position)
    // remain and nothing is said twice. The old sketch said 18.
    const unknowns = 4 * 4;
    const equations = constraints.reduce(
      (sum, k) => sum + (k.kind === "coincident" ? 2 : 1),
      0,
    );
    expect(unknowns - equations).toBe(2);
  });

  it("keeps the closing side's length when another side was not typed", () => {
    click({ x: 10, y: 0 });
    placeSized({ length: 20, angle: 90 }, {});
    placeSized({ length: 20, angle: 90 }, {});
    // The third side is CLICKED, so it carries no length of its own.
    const [a, b] = lines();
    click({
      x: b!.end.x + (a!.start.x - a!.end.x),
      y: b!.end.y + (a!.start.y - a!.end.y),
    });
    placeSized({ length: 20, angle: 90 }, {});
    expect(lines()).toHaveLength(4);
    const closing = lines().at(-1)!;
    expect(closing.end.x).toBeCloseTo(10, 9);
    expect(closing.end.y).toBeCloseTo(0, 9);
    expect(
      store().constraints.some(
        (k) => k.kind === "distance" && k.entity === closing.id,
      ),
    ).toBe(true);
  });
});
