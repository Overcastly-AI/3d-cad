/**
 * Benchmark 2026-12: the Dimension tool stays armed after a value (shaft
 * note 4), and Ctrl+Z takes back a typed shape whole (bracket note 3).
 */
import { beforeEach, describe, expect, it } from "vitest";

import { useSketchStore } from "./store";

const store = useSketchStore.getState;

const commit = (value: number) =>
  store().commitDimension({
    value,
    expression: null,
    name: null,
    driving: true,
  });

describe("the Dimension tool", () => {
  beforeEach(() => {
    store().exit();
    store().begin();
    store().choosePlane("XY");
    store().setTool("rect");
    store().placeAt({ x: 0, y: 0 });
    store().placeAt({ x: 40, y: 25 });
    store().dismissDrawDimensions();
    store().setTool("select");
  });

  it("re-arms after each value until Escape", () => {
    store().applyConstraint("distance"); // nothing selected: arms the tool
    expect(store().dimensionPick).toBe("distance");
    store().selectAt({ x: 20, y: 0.5 }, 2); // the bottom edge
    expect(store().dimensionEdit).not.toBeNull();
    commit(60);
    expect(store().dimensionEdit).toBeNull();
    expect(store().dimensionPick).toBe("distance");
    expect(store().hint).not.toBeNull();
    // A second dimension without pressing D again.
    store().selectAt({ x: 0.5, y: 12 }, 2); // the left edge
    expect(store().dimensionEdit).not.toBeNull();
    store().cancelDimension();
    expect(store().dimensionPick).toBe("distance");
    store().escape();
    expect(store().dimensionPick).toBeNull();
    expect(store().dimensionTool).toBeNull();
  });

  it("a dimension from a selection does not arm anything afterwards", () => {
    store().selectAt({ x: 20, y: 0.5 }, 2);
    store().applyConstraint("distance");
    commit(50);
    expect(store().dimensionPick).toBeNull();
  });
});

describe("undo after a typed shape", () => {
  beforeEach(() => {
    store().exit();
    store().begin();
    store().choosePlane("XY");
    store().setTool("rect");
  });

  it("one Ctrl+Z removes a rectangle whose size was typed", () => {
    store().placeAt({ x: 0, y: 0 });
    store().placeAt({ x: 30, y: 20 });
    store().commitDrawDimensions({ width: 100, height: 60 }, {});
    expect(store().entities.filter((e) => e.kind === "line")).toHaveLength(4);
    store().undo();
    expect(store().entities.filter((e) => e.kind === "line")).toHaveLength(0);
    store().redo();
    expect(store().entities.filter((e) => e.kind === "line")).toHaveLength(4);
  });
});
