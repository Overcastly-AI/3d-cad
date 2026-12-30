import { afterEach, describe, expect, it } from "vitest";

import { useFacePickStore } from "./facePickStore";

const signature = (z: number) => ({
  subshape_type: "face" as const,
  surface: "plane" as const,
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

  it("leaves the set unanswered when it is of another mesh or unread", () => {
    const unanswered = (open: () => void, unpicked: string) => {
      store().open([], { mesh: "older", face: 1 });
      open();
      expect(store()).toMatchObject({ picked: [], awaited: null, unpicked });
    };
    const changed = () => store().setOverlay(overlay("m"));
    const unread = () => store().setOverlayError("No.");
    unanswered(changed, "changed");
    // Pick data that arrives later says nothing about it.
    store().setOverlay(null);
    store().setOverlay(overlay("m"));
    expect(store().unpicked).toBe("changed");
    store().toggle(signature(5));
    expect(store()).toMatchObject({ picked: [signature(5)], unpicked: null });
    unanswered(unread, "unread");
    store().clearPicks();
    expect(store()).toMatchObject({ picked: [], unpicked: null });
    // With no face clicked there is nothing to miss.
    store().open([]);
    unread();
    expect(store().unpicked).toBeNull();
  });

  it("says when it is curved", () => {
    store().open([], { mesh: "m", face: 2 });
    store().setOverlay(overlay("m"));
    expect(store()).toMatchObject({ picked: [], unpicked: "curved" });
  });
});
