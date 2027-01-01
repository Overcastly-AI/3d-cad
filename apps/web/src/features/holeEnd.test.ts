import { describe, expect, it } from "vitest";

import type { HoleDepth, PlanarFaceSignature } from "../api/parts";
import { faceMidplaneSide, refMidplaneSide } from "./datum";
import { holeSettingsOf, defaultHoleForm } from "./hole";
import {
  buildHoleDepth,
  defaultHoleEnd,
  holeEndForm,
  type HoleEndForm,
  includedAngleError,
  targetDepthMm,
  type VertexTarget,
} from "./holeEnd";

const TOP: PlanarFaceSignature = {
  normal: { x: 0, y: 0, z: 1 },
  centroid: { x: 20, y: 12, z: 20 },
  area_mm2: 1000,
  subshape_type: "face",
  surface: "plane",
};

const VERTEX: VertexTarget = {
  kind: "vertex",
  end: "b",
  edge: {
    kind: "subshape",
    feature_id: "ex",
    subshape_type: "edge",
    selector: {
      selector_version: 1,
      signature: {
        subshape_type: "edge",
        curve: "line",
        end_a: { x: 0, y: 0, z: 0 },
        end_b: { x: 0, y: 0, z: 8 },
        midpoint: { x: 0, y: 0, z: 4 },
        length_mm: 8,
      },
    },
  },
};

const form = (change: Partial<HoleEndForm>): HoleEndForm => ({
  ...defaultHoleEnd(),
  ...change,
});

describe("where a hole ends", () => {
  it("gives a new blind hole a 118 degree drill point", () => {
    expect(buildHoleDepth(form({ depthMode: "blind" }), "mm")).toEqual({
      kind: "blind",
      depth_mm: 10,
      tip_angle_deg: 118,
    });
  });

  it("shows a hole stored without a tip as flat, and saves it as it was", () => {
    const stored: HoleDepth = { kind: "blind", depth_mm: 7 };
    const shown = holeEndForm(stored, String);
    expect(shown.bottom).toBe("flat");
    expect(buildHoleDepth(shown, "mm", stored)).toEqual(stored);
    // ... and one click gives it the standard point.
    expect(
      buildHoleDepth({ ...shown, bottom: "angled" }, "mm", stored),
    ).toEqual({ ...stored, tip_angle_deg: 118 });
  });

  it("gives a through-all hole made blind a point", () => {
    const shown = holeEndForm({ kind: "through_all" }, String);
    expect(shown.bottom).toBe("angled");
  });

  it("refuses an angle outside 0 to 180, and only when it is used", () => {
    for (const tipAngleInput of ["0", "180", "-5", "x"]) {
      expect(includedAngleError(tipAngleInput)).not.toBeNull();
      const bad = form({ depthMode: "blind", tipAngleInput });
      expect(buildHoleDepth(bad, "mm")).toBeNull();
      expect(buildHoleDepth({ ...bad, bottom: "flat" }, "mm")).toEqual({
        kind: "blind",
        depth_mm: 10,
      });
    }
  });

  it("needs a target before a To hole can be made", () => {
    const to = form({ depthMode: "to", bottom: "flat" });
    expect(buildHoleDepth(to, "mm")).toBeNull();
    expect(
      buildHoleDepth(
        { ...to, target: { source: "vertex", vertex: VERTEX } },
        "mm",
      ),
    ).toEqual({ kind: "to", target: VERTEX });
  });

  it("opens the next hole with the last bottom, but not the last target", () => {
    const settings = holeSettingsOf({
      face: {
        kind: "subshape",
        feature_id: "ex",
        subshape_type: "face",
        selector: { selector_version: 1, signature: TOP },
      },
      position: { x: 0, y: 0, z: 20 },
      diameter_mm: 5,
      depth: { kind: "to", target: VERTEX, tip_angle_deg: 135 },
    });
    const next = defaultHoleForm(null, "mm", settings);
    expect([next.depthMode, next.bottom, next.tipAngleInput]).toEqual([
      "to",
      "angled",
      "135",
    ]);
    expect(next.target).toEqual(refMidplaneSide(""));
  });

  it("measures how deep a To hole goes, for the picture", () => {
    const at = { x: 5, y: 5, z: 20 };
    const depth = (target: HoleEndForm["target"]) =>
      targetDepthMm(TOP, at, target);
    expect(depth({ source: "vertex", vertex: VERTEX })).toBeCloseTo(12);
    expect(depth(refMidplaneSide("origin:XY"))).toBeCloseTo(20);
    // Along the plane, behind the face, and a plane only the kernel knows.
    expect(depth(refMidplaneSide("origin:XZ"))).toBeNull();
    const above = { ...TOP, centroid: { x: 0, y: 0, z: 25 } };
    expect(
      depth(faceMidplaneSide({ signature: above, anchorId: "ex" })),
    ).toBeNull();
    expect(depth(refMidplaneSide("feature:d1"))).toBeNull();
    // A face tilted 45 degrees (z = x): 15 down at x = 5.
    const tilted = {
      ...TOP,
      normal: { x: -Math.SQRT1_2, y: 0, z: Math.SQRT1_2 },
      centroid: { x: 10, y: 0, z: 10 },
    };
    expect(
      depth(faceMidplaneSide({ signature: tilted, anchorId: "ex" })),
    ).toBeCloseTo(15);
  });
});
