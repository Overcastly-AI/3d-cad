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
    ).toEqual({ massG: 5, volume: 100, box, without: null, meshGlbId: null });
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
    ).toEqual({
      massG: 12,
      volume: 200,
      box: null,
      without: null,
      meshGlbId: null,
    });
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

  it("says why a part that did not build has no numbers", () => {
    expect(
      componentNumbers(
        instance("a", "part"),
        result({ instance_id: "a", properties: null }),
      ),
    ).toEqual({
      massG: null,
      volume: null,
      box: null,
      without: "No mass or size: this part did not build.",
      meshGlbId: null,
    });
  });

  const failed = { code: "x", message: "It failed." };
  const without = (kind: "part" | "assembly", ...rows: object[]) =>
    componentNumbers(instance("s", kind), result(...rows)).without;
  const inside = (id: string, extra: object = {}) =>
    row(id, 5, { path: ["s", id], ...extra });

  it("says a sub-assembly's numbers are without a part that did not build", () => {
    const gone = { properties: null, error: failed };
    expect(without("assembly", inside("x"), inside("y", gone))).toBe(
      "Without the part that did not build.",
    );
    expect(
      without(
        "assembly",
        inside("x", { incomplete: failed }),
        inside("y", gone),
        inside("z", gone),
      ),
    ).toBe(
      "Without the 2 parts that did not build, or the features that did not build in one part.",
    );
    expect(without("assembly", inside("y", gone))).toBe(
      "No mass or volume: none of its parts built.",
    );
  });

  it("says a part's numbers are without the features that failed", () => {
    expect(without("part", row("s", 5, { incomplete: failed }))).toBe(
      "Without the features that did not build.",
    );
    expect(without("assembly", inside("x", { incomplete: failed }))).toBe(
      "Without the features that did not build in one part.",
    );
  });

  it("does not say it for a failure somewhere else, or before a result", () => {
    const other = row("t", 5, { incomplete: failed });
    expect(without("part", row("s", 5), other)).toBeNull();
    expect(without("part")).toBeNull();
  });
});
