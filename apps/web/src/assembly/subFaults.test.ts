import { describe, expect, it } from "vitest";

import type { EvaluatedInstance, SubAssemblyFault } from "../api/assemblies";
import { subFaultNotes } from "./subFaults";

const hub = {
  instance_id: "hub-1",
  name: "Hub <1>",
  sub_assembly: {
    assembly_id: "hub-doc",
    instances: [],
    mates: [{ mate_id: "j", mate: { type: "joint" } }],
  },
};
const request = {
  instances: [
    {
      instance_id: "wheel-1",
      name: "Wheel <1>",
      sub_assembly: { assembly_id: "wheel-doc", instances: [hub], mates: [] },
    },
  ] as unknown as EvaluatedInstance[],
};
const dropped = {
  path: ["wheel-1", "hub-1"],
  status: "under_constrained",
  mate_errors: [{ mate_id: "j", error: { code: "x", message: "gone" } }],
} as unknown as SubAssemblyFault;

describe("subFaultNotes", () => {
  it("names the faulty sub-assembly by its path and says what broke", () => {
    expect(subFaultNotes([dropped], request)).toEqual([
      {
        key: "wheel-1/hub-1",
        componentId: "wheel-1",
        name: "Wheel <1> / Hub <1>",
        summary: "1 joint unresolved",
        assemblyId: "hub-doc",
      },
    ]);
  });

  it("counts failed patterns, and a conflict that names no mate", () => {
    const fault = {
      path: ["wheel-1"],
      status: "conflicting",
      pattern_errors: [{ pattern_id: "p", error_code: "pattern_too_large" }],
    } as unknown as SubAssemblyFault;
    expect(subFaultNotes([fault], request)[0]?.summary).toBe(
      "joints conflicting, 1 pattern failed",
    );
  });
});
