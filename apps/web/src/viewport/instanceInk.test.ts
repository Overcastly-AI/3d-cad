import { OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { screenSizePx } from "./InstanceInk";

describe("screenSizePx", () => {
  it("reads a parallel view's scale, wherever the component stands", () => {
    const camera = new OrthographicCamera(-100, 100, 50, -50, 0.1, 1000);
    camera.updateMatrixWorld();
    // 100 mm tall on 800 px is 8 px/mm.
    expect(screenSizePx(new Vector3(0, 0, -10), 3, camera, 800)).toBeCloseTo(
      48,
    );
    expect(screenSizePx(new Vector3(0, 0, -500), 3, camera, 800)).toBeCloseTo(
      48,
    );
  });

  it("shrinks with distance in perspective, and is large at the eye", () => {
    const camera = new PerspectiveCamera(90, 1, 0.1, 1000);
    camera.position.set(0, 0, 100);
    camera.updateMatrixWorld();
    // At 90 degrees, 100 mm away, the 800 px show 200 mm.
    expect(screenSizePx(new Vector3(), 5, camera, 800)).toBeCloseTo(40);
    expect(screenSizePx(new Vector3(0, 0, -100), 5, camera, 800)).toBeCloseTo(
      20,
    );
    expect(screenSizePx(new Vector3(0, 0, 98), 5, camera, 800)).toBe(Infinity);
  });
});
