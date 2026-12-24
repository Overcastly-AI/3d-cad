import { beforeEach, describe, expect, it } from "vitest";

import type { SketchConstraint } from "./constraints";
import {
  checkableConstraints,
  makeDriven,
  overDefinedMembers,
} from "./overDefined";
import { currentReadoutsFor, type SolvedReadout } from "./readouts";
import { useSketchStore } from "./store";

const pin: SketchConstraint = {
  kind: "fixed",
  point: { entity: "origin", point: "position" },
};
const length = (
  entity: string,
  value_mm: number,
  extra: { expression?: string; name?: string } = {},
): SketchConstraint => ({ kind: "distance", entity, value_mm, ...extra });

const readout = (
  constraint_index: number,
  value: number,
  expression: string | null,
): [number, SolvedReadout] => [
  constraint_index,
  {
    constraint_index,
    value,
    expression,
    unit: "mm",
    driving: true,
    name: null,
  },
];

describe("overDefinedMembers", () => {
  it("lists sizes first, then relations, and never the frame's own pins", () => {
    const constraints: SketchConstraint[] = [
      pin,
      { kind: "vertical", entity: "e2" },
      length("e1", 30),
      { kind: "angle", a: "e1", b: "e2", value_deg: 45 },
    ];
    expect(
      overDefinedMembers([0, 1, 2, 3], constraints, new Map()).map((m) => [
        m.index,
        m.value,
        m.unit,
        m.canDrive,
      ]),
    ).toEqual([
      [2, 30, "mm", true],
      [3, 45, "deg", true],
      [1, null, null, false],
    ]);
  });

  it("will not offer to drive a dimension another formula reads", () => {
    const constraints = [
      length("e1", 30, { name: "w" }),
      length("e2", 15, { expression: "w/2" }),
      length("e3", 15, { name: "wide" }),
    ];
    const byIndex = new Map(
      overDefinedMembers([0, 1, 2], constraints, new Map()).map((m) => [
        m.index,
        m.canDrive,
      ]),
    );
    expect([byIndex.get(0), byIndex.get(1), byIndex.get(2)]).toEqual([
      false,
      true,
      true,
    ]);
  });
});

describe("checkableConstraints", () => {
  it("sends the value a formula came to", () => {
    const constraints = [
      length("e1", 1, { expression: "w/2" }),
      length("e2", 7, { expression: "h/2" }),
    ];
    const readouts = new Map([readout(0, 15, "w/2"), readout(1, 7, "h/2")]);
    expect(checkableConstraints(constraints, readouts)).toEqual([
      { kind: "distance", entity: "e1", value_mm: 15, expression: null },
      { kind: "distance", entity: "e2", value_mm: 7, expression: null },
    ]);
  });
});

describe("currentReadoutsFor", () => {
  it("drops a readout the constraints have moved on from", () => {
    const solvedFor = [
      length("e1", 15),
      length("e2", 7, { expression: "w/2" }),
      length("e3", 10),
      length("e4", 7, { expression: "w" }),
      { ...length("e5", 3), driving: false },
    ];
    const constraints = [
      length("e1", 14),
      length("e2", 7, { expression: "h/2" }),
      { ...length("e3", 10), driving: false },
      length("e4", 7, { expression: "w" }),
      { ...length("e5", 3), driving: false },
    ];
    const readouts = new Map([
      readout(0, 15, null),
      readout(1, 99, "w/2"),
      readout(2, 10, null),
      readout(3, 8, "w"),
      readout(4, 5, null),
      readout(9, 1, null),
    ]);
    const current = currentReadoutsFor(readouts, constraints, solvedFor);
    expect([...current.keys()]).toEqual([3, 4]);
  });

  it("keeps a part parameter's readout, whatever formula comes back", () => {
    const constraints = [length("e1", 20, { expression: "W" })];
    const readouts = new Map([readout(0, 30, "30")]);
    expect(
      currentReadoutsFor(readouts, constraints, [...constraints]).get(0)?.value,
    ).toBe(30);
  });
});

describe("makeDriven", () => {
  beforeEach(() => useSketchStore.getState().exit());

  it("is one undoable edit, and drops the formula it no longer obeys", () => {
    useSketchStore.setState({
      mode: "draw",
      constraints: [length("e1", 10, { expression: "w" }), length("e2", 5)],
      revision: 4,
    });
    makeDriven(0);
    const after = useSketchStore.getState();
    expect(after.revision).toBe(5);
    expect(after.constraints[0]).toMatchObject({
      driving: false,
      expression: null,
    });
    expect(after.constraints[1]).toEqual(length("e2", 5));
    after.undo();
    expect(useSketchStore.getState().constraints[0]).toMatchObject({
      expression: "w",
    });
  });
});
