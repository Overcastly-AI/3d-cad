import { beforeEach, describe, expect, it } from "vitest";

import type { OverlayResult } from "../api/measure";
import type { OverlayFace } from "../api/parts";
import {
  type AxisCylinder,
  axisCylinder,
  axisSegment,
  wrapsHalfway,
} from "./cylinderFaces";
import {
  cylinderPoints,
  facePoints,
  nearestPoint,
  originCandidates,
  toOriginPick,
} from "./jointOrigins";
import {
  buildJointMate,
  newJointDraft,
  originLocalPoint,
  parseJointDraft,
} from "./joints";
import { buildMate } from "./mates";
import { useMateAuthoringStore } from "./mateStore";

/** A Ø10 bore up Z through a 20 mm plate, at (20, 12.5). */
const bore: AxisCylinder = {
  subshape_type: "face",
  surface: "cylinder",
  axis_origin: { x: 20, y: 12.5, z: -4 },
  axis_dir: { x: 0, y: 0, z: 1 },
  radius_mm: 5,
  centroid: { x: 20, y: 12.5, z: 10 },
  axis_start: { x: 20, y: 12.5, z: 0 },
  axis_end: { x: 20, y: 12.5, z: 20 },
  concave: true,
};
const boreFace = {
  index: 2,
  planar: false,
  signature: null,
  cylinder: bore,
} as unknown as OverlayFace;
const topFace = {
  index: 1,
  planar: true,
  signature: {
    subshape_type: "face",
    surface: "plane",
    normal: { x: 0, y: 0, z: 1 },
    centroid: { x: 25, y: 12.5, z: 20 },
    area_mm2: 900,
  },
} as unknown as OverlayFace;
const overlay = {
  vertices: [],
  faces: [topFace, boreFace],
  edges: [],
} as unknown as OverlayResult;

describe("cylindrical faces as joint origins", () => {
  it("offers both ends and the middle of the axis, and says what it is", () => {
    const points = cylinderPoints(originCandidates(overlay), 2);
    expect(points.map((c) => [c.key, c.point.z, c.label])).toEqual([
      ["cylinder-2-start", 0, "Bore Ø10 axis start at 20, 12.5, 0 millimetres"],
      [
        "cylinder-2-mid",
        10,
        "Bore Ø10 axis midpoint at 20, 12.5, 10 millimetres",
      ],
      ["cylinder-2-end", 20, "Bore Ø10 axis end at 20, 12.5, 20 millimetres"],
    ]);
    // A cursor on the wall, near the top.
    expect(nearestPoint(points, { x: 25, y: 12.5, z: 16 })?.key).toBe(
      "cylinder-2-end",
    );
  });

  it("leaves a planar face's points as they were", () => {
    const all = originCandidates(overlay);
    expect(facePoints(all, 1).map((c) => c.key)).toEqual(["face-1"]);
    expect(all.filter((c) => c.standing).map((c) => c.key)).toEqual([
      "face-1",
      "cylinder-2-mid",
    ]);
  });

  it("sends the end it was picked at and draws it there", () => {
    const [start] = cylinderPoints(originCandidates(overlay), 2);
    if (start === undefined) throw new Error("no start point");
    const draft = newJointDraft();
    const parsed = parseJointDraft(draft, "mm");
    if (!parsed.ok) throw new Error("the default draft must parse");
    const mate = buildJointMate(
      draft,
      parsed.parsed,
      toOriginPick("a", start),
      toOriginPick("b", start),
    );
    expect(mate.a).toMatchObject({
      kind: "cylinder_axis",
      at: "start",
      signature: bore,
    });
    expect(originLocalPoint(mate.a)).toEqual({ x: 20, y: 12.5, z: 0 });
  });

  it("ignores a cylinder without its extent (an older service)", () => {
    const old = { ...boreFace, cylinder: { ...bore, axis_end: null } };
    expect(axisCylinder(old as OverlayFace)).toBeNull();
  });

  it("marks a half round at rest but not a fillet", () => {
    const at = (x: number) => ({
      ...bore,
      centroid: { x: 20 + x, y: 12.5, z: 10 },
    });
    expect(wrapsHalfway(bore)).toBe(true);
    expect(wrapsHalfway(at((5 * 2) / Math.PI))).toBe(true);
    expect(wrapsHalfway(at((5 * 2 * Math.SQRT2) / Math.PI))).toBe(false);
  });

  it("draws the axis a radius past each end", () => {
    expect(axisSegment(bore)).toEqual([
      { x: 20, y: 12.5, z: -5 },
      { x: 20, y: 12.5, z: 25 },
    ]);
  });
});

describe("Concentric by a cylindrical face", () => {
  beforeEach(() => useMateAuthoringStore.getState().clear());

  it("collects a face and an edge into one mate", () => {
    const edge = {
      subshape_type: "edge" as const,
      curve: "circle" as const,
      end_a: { x: 5, y: 0, z: 0 },
      end_b: { x: 5, y: 0, z: 0 },
      midpoint: { x: -5, y: 0, z: 0 },
      length_mm: 31.4,
    };
    const store = useMateAuthoringStore.getState();
    store.setTool("concentric");
    store.pickAxis("a", 2, bore);
    store.pickAxis("b", 0, edge);
    const { picks } = useMateAuthoringStore.getState();
    expect(buildMate("concentric", picks)).toEqual({
      type: "concentric",
      a: { kind: "axis", instance_id: "a", signature: bore },
      b: { kind: "axis", instance_id: "b", signature: edge },
    });
  });
});
