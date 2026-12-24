import { describe, expect, it } from "vitest";

import { ribGhostGeometry } from "./RibPreviewLayer";

describe("ribGhostGeometry", () => {
  it("turns kernel Z-up into the scene's Y-up, triangles and edges alike", () => {
    const { surface, lines } = ribGhostGeometry({
      triangles: [0, 0, 5, 1, 0, 5, 0, 1, 5],
      edges: [
        [
          { x: 0, y: 0, z: 0 },
          { x: 0, y: 0, z: 5 },
          { x: 0, y: 2, z: 5 },
        ],
      ],
      volume_mm3: 1,
    });
    const at = (g: typeof surface) =>
      Array.from(g.getAttribute("position").array).map((v) => v + 0);
    expect(at(surface)).toEqual([0, 5, 0, 1, 5, 0, 0, 5, -1]);
    // A triangle facing the kernel's +Z faces the scene's +Y.
    expect(surface.getAttribute("normal").getY(0)).toBeCloseTo(1);
    // Two segments: each polyline point but the ends is drawn twice.
    expect(at(lines)).toEqual([0, 0, 0, 0, 5, 0, 0, 5, 0, 0, 5, -2]);
  });
});
