import { beforeEach, describe, expect, it } from "vitest";

import type { ScopeParameter } from "../features/fieldFormulas";
import { constraintGlyphs, type SketchConstraint } from "./constraints";
import { liveReadouts } from "./liveReadouts";
import { checkableConstraints, makeDriven } from "./overDefined";
import { useSketchStore } from "./store";
import type { SketchEntity } from "./tools";

const W: ScopeParameter = { name: "W", value: 30, unit: "length" };
const store = useSketchStore.getState;
const line = (id: string, y: number, length: number): SketchEntity => ({
  id,
  kind: "line",
  construction: false,
  start: { x: 0, y },
  end: { x: length, y },
});
const size = (
  entity: string,
  value_mm: number,
  extra: { expression?: string; name?: string } = {},
): SketchConstraint => ({ kind: "distance", entity, value_mm, ...extra });

const live = (unit: "mm" | "in" = "mm", parameters = [W]) =>
  liveReadouts(store(), parameters, unit);
const labels = () =>
  constraintGlyphs(
    store().constraints,
    store().entities,
    3,
    live().readouts,
    "mm",
  ).map((glyph) => glyph.label);

function open(constraints: SketchConstraint[], revision = 1): void {
  store().exit();
  useSketchStore.setState({
    mode: "draw",
    entities: [line("e1", 0, 50), line("e2", 9, 30)],
    constraints,
    revision,
  });
}

/** What an evaluate brings back: the parameters already filled in. */
function solve(...values: number[]): void {
  store().adoptSolved(
    store().entities,
    { status: "converged", dof: 0, conflicting: [], redundant: [] },
    values.map((value_mm, constraint_index) => ({
      constraint_index,
      driving: true,
      expression: "30",
      name: null,
      value_mm,
    })),
    [],
  );
}

describe("liveReadouts", () => {
  beforeEach(() => store().exit());

  it("reads a parameter's formula before, during and without a solve", () => {
    open([size("e1", 50), size("e2", 20, { expression: "W" })]);
    expect(labels()).toEqual(["50", "30"]);
    expect(live().settled).toBe(true);
    solve(50, 30);
    expect(labels()).toEqual(["50", "30"]);
    store().removeConstraint(0);
    expect(labels()).toEqual(["30"]);
  });

  it("follows a retyped dimension another formula reads", () => {
    open([
      size("e1", 15, { name: "h" }),
      size("e2", 7.5, { expression: "k", name: "half" }),
      size("e2", 7.5, { expression: "h/2", name: "k" }),
    ]);
    solve(15, 7.5, 7.5);
    useSketchStore.setState({
      constraints: [
        size("e1", 14, { name: "h" }),
        ...store().constraints.slice(1),
      ],
    });
    expect(labels()).toEqual(["14", "7", "7"]);
  });

  it("keeps the solved size when it is made driven", () => {
    open([size("e1", 50), size("e2", 20, { expression: "W" })]);
    solve(50, 30);
    makeDriven(1);
    expect(labels()).toEqual(["50", "(30)"]);
  });

  it("does not check a triangle with numbers from before the edit", () => {
    open([
      size("e1", 50),
      size("e2", 20, { expression: "W" }),
      size("e3", 20, { expression: "W" }),
    ]);
    const sent = checkableConstraints(store().constraints, live().readouts);
    expect(sent.map((c) => "value_mm" in c && c.value_mm)).toEqual([
      50, 30, 30,
    ]);
  });

  it("waits for the solve where a bare number could be inches or mm", () => {
    open([size("e1", 50), size("e2", 20, { expression: "W + 1" })]);
    expect(live("mm").readouts.get(1)?.value).toBe(31);
    expect(live("in").settled).toBe(false);
    solve(50, 55.4);
    expect(live("in").settled).toBe(true);
    expect(live("in").readouts.get(1)?.value).toBe(55.4);
    useSketchStore.setState({
      constraints: [size("e1", 40), ...store().constraints.slice(1)],
    });
    expect(live("in").settled).toBe(false);
  });

  it("waits on a cycle, an unknown name and a size below zero", () => {
    for (const expression of ["a", "nope", "W - 40"]) {
      open([size("e1", 50, { expression, name: "a" })]);
      expect(live()).toEqual({ readouts: new Map(), settled: false });
    }
  });
});
