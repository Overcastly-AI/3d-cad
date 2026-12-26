import { afterEach, describe, expect, it } from "vitest";

import { useFacePickStore } from "./facePickStore";

const signature = (z: number) => ({
  centroid: { x: 0, y: 0, z },
  normal: { x: 0, y: 0, z: 1 },
  area_mm2: 4,
});
const overlay = (meshId: string) =>
  ({
    meshId,
    edges: [],
    vertices: [],
    faces: [
      { index: 0, planar: true, signature: signature(0) },
      { index: 1, planar: true, signature: signature(5) },
      { index: 2, planar: false, signature: null },
    ],
  }) as never;
const store = () => useFacePickStore.getState();

afterEach(() => store().close());

describe("a face clicked just before the command opened", () => {
  it("is picked once its pick data arrives, and only once", () => {
    store().open([], { mesh: "m", face: 1 });
    expect(store().picked).toEqual([]);
    store().setOverlay(overlay("m"));
    expect(store().picked).toEqual([signature(5)]);
    expect(store().awaited).toBeNull();
    store().clearPicks();
    store().setOverlay(overlay("m"));
    expect(store().picked).toEqual([]);
  });

  it("is dropped when it is curved, of another mesh, or cannot be read", () => {
    for (const [face, mesh] of [
      [2, "m"],
      [1, "other"],
    ] as const) {
      store().open([], { mesh, face });
      store().setOverlay(overlay("m"));
      expect(store()).toMatchObject({ picked: [], awaited: null });
    }
    store().open([], { mesh: "m", face: 1 });
    store().setOverlayError("No.");
    expect(store().awaited).toBeNull();
  });
});
