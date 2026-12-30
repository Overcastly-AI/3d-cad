import { PhysicalPathTracingMaterial } from "three-gpu-pathtracer";
import { describe, expect, it } from "vitest";

import { pictureShader } from "./tracerShader";

describe("the path tracer's shader", () => {
  it("still has every place Loft changes", () => {
    const { fragmentShader } = new PhysicalPathTracingMaterial();
    const own = pictureShader(fragmentShader);
    for (const name of ["lookGrain(", "pictureCut", "uFloor", "uHatch"]) {
      expect(own).toContain(name);
    }
    expect(own).not.toContain("float roughness = material.roughness;");
  });

  it("refuses one that does not", () => {
    expect(() => pictureShader("void main() {}")).toThrow(/was not found/);
  });
});
