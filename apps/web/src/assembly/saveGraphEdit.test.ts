import { describe, expect, it } from "vitest";

import {
  type GraphPart,
  instanceRemoval,
  jointValueEdit,
  placementEdit,
} from "./saveGraphEdit";

const at = (x: number) => ({
  position: { x, y: 0, z: 0 },
  orientation: { x: 0, y: 0, z: 0, w: 1 },
});

const graph = (over: object = {}, mates: object[] = []): GraphPart =>
  ({
    doc_version: 1,
    instances: [
      { id: "a", name: "A", grounded: true, placement: at(0), order_index: 0 },
      {
        id: "b",
        name: "B",
        grounded: false,
        placement: at(80),
        order_index: 1,
        ...over,
      },
    ],
    mates,
    patterns: [],
    mirrors: [],
  }) as unknown as GraphPart;

const joint = (rot_deg: number) => ({
  id: "m",
  mate: {
    type: "joint",
    a: { instance_id: "a" },
    b: { instance_id: "b" },
    value: { rot_deg, lin_mm: null },
  },
});

describe("what an assembly edit replaces", () => {
  it("removing a component takes its joints, but not its row number", () => {
    const { of, done } = instanceRemoval("b");
    expect(of(graph({ order_index: 4 }))).toEqual(of(graph()));
    expect(of(graph({ placement: at(90) }))).not.toEqual(of(graph()));
    expect(of(graph({}, [joint(0)]))).not.toEqual(of(graph()));
    expect(done(graph())).toBe(false);
    expect(done({ doc_version: 2, instances: [] })).toBe(true);
  });

  it("a move is only the place, stored to within rounding", () => {
    const { of, done } = placementEdit("b", at(90));
    expect(of(graph({ name: "Other" }))).toEqual(of(graph()));
    expect(done(graph({ placement: at(90 + 1e-12) }))).toBe(true);
    expect(done(graph({ placement: at(90.01) }))).toBe(false);
  });

  it("driving a joint is only its value", () => {
    const { of, done } = jointValueEdit("m", { rot_deg: 30, lin_mm: null });
    expect(of(graph({ grounded: true }, [joint(0)]))).toEqual(
      of(graph({}, [joint(0)])),
    );
    expect(done(graph({}, [joint(30)]))).toBe(true);
    expect(done(graph({}, [joint(20)]))).toBe(false);
  });
});
