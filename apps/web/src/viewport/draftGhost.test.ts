import { BoxGeometry } from "three";
import { describe, expect, it } from "vitest";

import type { PlanarFaceSignature } from "../api/parts";
import { occtToSceneTuple } from "../sketch/plane";
import { buildDraftGhost, draftPoint } from "./draftGhost";

/** A side face of the 40x40x20 draft-frustum golden box, by outward normal. */
function side(nx: number, ny: number): PlanarFaceSignature {
  return {
    subshape_type: "face",
    surface: "plane",
    normal: { x: nx, y: ny, z: 0 },
    centroid: { x: 20 + 20 * nx, y: 20 + 20 * ny, z: 10 },
    area_mm2: 800,
  };
}
const SIDES = [side(1, 0), side(-1, 0), side(0, 1), side(0, -1)];
const XY = { base: "XY" as const, offsetMm: 0, flip: false };

describe("draftPoint (the draft-frustum golden, 5 deg about XY)", () => {
  it("narrows the top to 40 - 2 * 20 * tan(5 deg) = 36.50045 mm", () => {
    const low = draftPoint([0, 0, 20], SIDES, XY, 5);
    const high = draftPoint([40, 40, 20], SIDES, XY, 5);
    expect(high[0] - low[0]).toBeCloseTo(36.50045, 4);
    expect(high[1] - low[1]).toBeCloseTo(36.50045, 4);
  });

  it("leaves the base on the neutral plane where it is", () => {
    expect(draftPoint([40, 40, 0], SIDES, XY, 5)).toEqual([40, 40, 0]);
  });

  it("widens the top for a negative angle, and flips with the pull", () => {
    expect(draftPoint([40, 20, 20], SIDES, XY, -5)[0]).toBeGreaterThan(40);
    expect(
      draftPoint([40, 20, 20], SIDES, { ...XY, flip: true }, 5)[0],
    ).toBeGreaterThan(40);
  });

  it("does not move a point off every picked face", () => {
    expect(draftPoint([20, 20, 20], SIDES, XY, 5)).toEqual([20, 20, 20]);
  });
});

describe("buildDraftGhost", () => {
  it("moves the drawn mesh's top vertices inward, in the scene frame", () => {
    // The box in the scene frame: occt (0..40, 0..40, 0..20).
    const box = new BoxGeometry(40, 20, 40);
    const [cx, cy, cz] = occtToSceneTuple([20, 20, 10]);
    box.translate(cx, cy, cz);
    const built = buildDraftGhost(box, SIDES, XY, 5);
    expect(built).not.toBeNull();
    expect(built?.moved).toBeGreaterThan(0);
    built?.geometry.computeBoundingBox();
    const bb = built?.geometry.boundingBox;
    // The base keeps its 40 mm footprint; the ghost is no wider.
    expect((bb?.max.x ?? 0) - (bb?.min.x ?? 0)).toBeCloseTo(40, 4);
  });

  it("shows nothing once the taper folds the walls past the body", () => {
    // 85 deg on a 20 mm wall moves its top edge 20 * tan(85) = 229 mm, far
    // past the 60 mm diagonal: the kernel refuses that draft.
    const box = new BoxGeometry(40, 20, 40);
    const [cx, cy, cz] = occtToSceneTuple([20, 20, 10]);
    box.translate(cx, cy, cz);
    expect(buildDraftGhost(box, SIDES, XY, 85)).toBeNull();
  });

  it("shows nothing at zero angle or with no faces", () => {
    const box = new BoxGeometry(1, 1, 1);
    expect(buildDraftGhost(box, SIDES, XY, 0)).toBeNull();
    expect(buildDraftGhost(box, [], XY, 5)).toBeNull();
  });
});
