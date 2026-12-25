import { describe, expect, it } from "vitest";

import type {
  EvaluateAssemblyResult,
  InstanceResponse,
} from "../api/assemblies";
import { componentNumbers } from "./componentNumbers";

const instance = (id: string, kind: "part" | "assembly") =>
  ({ id, ref_document_kind: kind }) as InstanceResponse;
const box = { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 2, z: 3 } };
const row = (
  instance_id: string,
  mass_g: number | null,
  extra: object = {},
) => ({
  instance_id,
  properties: { volume: 100, mass_g, bounding_box: box },
  ...extra,
});
const result = (...instances: object[]) =>
  ({ instances }) as unknown as EvaluateAssemblyResult;

describe("componentNumbers", () => {
  it("reads a part's own", () => {
    expect(
      componentNumbers(
        instance("a", "part"),
        result(row("a", 5), row("b", 7), row("a", 5, { pattern: {} })),
      ),
    ).toEqual({ massG: 5, volume: 100, box });
  });

  it("adds up a sub-assembly, and gives no size", () => {
    expect(
      componentNumbers(
        instance("s", "assembly"),
        result(
          row("x", 5, { path: ["s", "x"] }),
          row("y", 7, { path: ["s", "y"] }),
          row("z", 9, { path: ["t", "z"] }),
        ),
      ),
    ).toEqual({ massG: 12, volume: 200, box: null });
  });

  it("has no mass while a part in it has no material", () => {
    expect(
      componentNumbers(
        instance("s", "assembly"),
        result(
          row("x", 5, { path: ["s", "x"] }),
          row("y", null, { path: ["s", "y"] }),
        ),
      ),
    ).toMatchObject({ massG: null, volume: 200 });
  });

  it("claims nothing for a part that did not build", () => {
    expect(
      componentNumbers(
        instance("a", "part"),
        result({ instance_id: "a", properties: null }),
      ),
    ).toEqual({ massG: null, volume: null, box: null });
  });
});
