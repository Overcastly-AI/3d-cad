import { Ray, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import type { DatumPlaneOption } from "../sketch/plane";
import {
  clearanceOf,
  clipPlaneOf,
  clipRayToKept,
  createSectionStore,
  DEFAULT_SECTION,
  isRemoved,
  middleOffset,
  readSection,
  resolveSectionPlane,
  sectionKey,
  type SectionStorage,
} from "./sectionView";

function memory(): SectionStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

describe("resolveSectionPlane", () => {
  it("puts the XY plane on the ground with its normal up the scene's Y", () => {
    const plane = resolveSectionPlane(
      { source: { kind: "origin", plane: "XY" }, offsetMm: 14, flip: false },
      [],
    );
    // Kernel +Z is scene +Y: an XY section 14 mm up cuts at scene y = 14.
    expect(plane?.point).toEqual([0, 14, 0]);
    expect(plane?.normal).toEqual([0, 1, 0]);
  });

  it("flips the removed side without moving the plane", () => {
    const plane = resolveSectionPlane(
      { source: { kind: "origin", plane: "YZ" }, offsetMm: 30, flip: true },
      [],
    );
    expect(plane?.point).toEqual([30, 0, 0]);
    expect(plane?.normal).toEqual([-1, -0, -0]);
  });

  it("reads a picked face in the kernel frame and rotates it into the scene", () => {
    const plane = resolveSectionPlane(
      {
        source: {
          kind: "face",
          centroid: [40, 30, 2],
          normal: [0, 0, 1],
          label: "Floor",
        },
        offsetMm: 0,
        flip: false,
      },
      [],
    );
    expect(plane?.point).toEqual([40, 2, -30]);
    expect(plane?.normal).toEqual([0, 1, 0]);
  });

  it("follows a datum plane, and is null once the datum is gone", () => {
    const datum: DatumPlaneOption = {
      id: "d1",
      name: "Plane1",
      spec: {
        kind: "offset",
        base: "XY",
        offsetMm: 10,
        flip: false,
        datumFeatureId: "d1",
      },
    };
    const settings = {
      source: { kind: "datum" as const, featureId: "d1", label: "Plane1" },
      offsetMm: 2,
      flip: false,
    };
    expect(resolveSectionPlane(settings, [datum])?.point).toEqual([0, 12, 0]);
    expect(resolveSectionPlane(settings, [])).toBeNull();
  });
});

describe("the clip plane and the pick ray", () => {
  // An XY section 10 mm up: everything above scene y = 10 is removed.
  const clip = clipPlaneOf({ point: [0, 10, 0], normal: [0, 1, 0] });

  it("removes the side the normal points to", () => {
    expect(isRemoved(clip, new Vector3(0, 20, 0))).toBe(true);
    expect(isRemoved(clip, new Vector3(0, 5, 0))).toBe(false);
  });

  it("starts a ray from above at the plane, so it picks the cut model", () => {
    const caster = { near: 0, far: Infinity };
    const ray = new Ray(new Vector3(0, 100, 0), new Vector3(0, -1, 0));
    expect(clipRayToKept(clip, ray, caster)).toBe(true);
    expect(caster.near).toBeCloseTo(90);
    expect(caster.far).toBe(Infinity);
  });

  it("stops a ray from below at the plane", () => {
    const caster = { near: 0, far: Infinity };
    const ray = new Ray(new Vector3(0, -50, 0), new Vector3(0, 1, 0));
    expect(clipRayToKept(clip, ray, caster)).toBe(true);
    expect(caster.far).toBeCloseTo(60);
  });

  it("picks nothing along a ray wholly in the removed side", () => {
    const caster = { near: 0, far: Infinity };
    const away = new Ray(new Vector3(0, 50, 0), new Vector3(0, 1, 0));
    expect(clipRayToKept(clip, away, caster)).toBe(false);
    expect(caster.far).toBe(caster.near);
    const parallel = { near: 0, far: Infinity };
    const along = new Ray(new Vector3(0, 50, 0), new Vector3(1, 0, 0));
    expect(clipRayToKept(clip, along, parallel)).toBe(false);
  });
});

describe("placing the plane", () => {
  it("opens through the middle, without the kernel box's tolerance gap", () => {
    expect(middleOffset([-60.0000001, 0.0000001])).toBe(-30);
    expect(Object.is(middleOffset([-10, 10]), 0)).toBe(true);
    expect(middleOffset([0, 0.001])).toBe(0.001);
  });

  it("clips a face lying on the plane, whichever way the section faces", () => {
    for (const normal of [
      [0, 1, 0],
      [0, -1, 0],
    ] as const) {
      const clip = clipPlaneOf({
        point: [0, 10, 0],
        normal: [...normal],
        clearance: clearanceOf([0, 80]),
      });
      expect(isRemoved(clip, new Vector3(3, 10, 4))).toBe(true);
      // Only a hair of the kept side goes with it.
      expect(isRemoved(clip, new Vector3(3, 10 - normal[1] * 0.002, 4))).toBe(
        false,
      );
    }
  });
});

describe("the section store", () => {
  it("remembers each user's section of each part on its own", () => {
    const storage = memory();
    const store = createSectionStore(storage);
    const mine = sectionKey("u1", "p1");
    store.getState().setSubject(mine);
    expect(store.getState().active).toBe(false);
    expect(store.getState().source).toEqual(DEFAULT_SECTION.source);
    store.getState().setSource({ kind: "origin", plane: "XY" });
    store.getState().setOffset(14);
    store.getState().setFlip(true);
    store.getState().toggle();

    store.getState().setSubject(sectionKey("u2", "p1"));
    expect(store.getState().active).toBe(false);
    expect(store.getState().offsetMm).toBeNull();

    store.getState().setSubject(mine);
    expect(store.getState()).toMatchObject({
      active: true,
      source: { kind: "origin", plane: "XY" },
      offsetMm: 14,
      flip: true,
    });
  });

  it("leaves an origin plane to be placed, and cuts exactly at a chosen face", () => {
    const store = createSectionStore(memory());
    store.getState().setSubject("k");
    store.getState().setOffset(5);
    store.getState().setFlip(true);
    store.getState().setSource({ kind: "origin", plane: "YZ" });
    expect(store.getState()).toMatchObject({ offsetMm: null, flip: false });
    store.getState().setOffset(5);
    store.getState().setSource({
      kind: "face",
      centroid: [0, 0, 2],
      normal: [0, 0, 1],
      label: "Face 1",
    });
    expect(store.getState().offsetMm).toBe(0);
  });

  it("ignores a stored value that does not parse", () => {
    const storage = memory();
    storage.data.set("bad", "{not json");
    storage.data.set("worse", JSON.stringify({ source: { kind: "lasso" } }));
    expect(readSection(storage, "bad")).toBeNull();
    expect(readSection(storage, "worse")).toBeNull();
    expect(readSection(storage, "missing")).toBeNull();
  });
});
