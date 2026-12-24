import { BufferAttribute, BufferGeometry, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { placeMatrix } from "../routes/part/PatternPreviewLayer";
import { scopeRemoves } from "../features/patternScope";
import { ghostSurface, repeatSegments } from "./FeatureGhosts";

describe("where a patterned feature's ghost goes", () => {
  const at = { i: 1, j: 0, skipped: false };

  it("shifts a row's copy in the scene frame (kernel Z is scene Y)", () => {
    const m = placeMatrix(
      { ring: null },
      { ...at, offset: { x: 10, y: 5, z: 2 }, angleDeg: 0 },
    );
    expect(new Vector3().applyMatrix4(m).toArray()).toEqual([10, 2, -5]);
  });

  it("turns a ring's copy about its axis, not only moves it", () => {
    const ring = {
      point: { x: 10, y: 0, z: 0 },
      direction: { x: 0, y: 0, z: 1 },
      angleDeg: 360,
      count: 4,
    };
    const m = placeMatrix(
      { ring },
      { ...at, offset: { x: 0, y: 0, z: 0 }, angleDeg: 90 },
    );
    // Kernel (20, 0) turns to (10, 10) about (10, 0): scene (10, 0, -10).
    const [x, y, z] = new Vector3(20, 0, 0).applyMatrix4(m).toArray();
    expect(x).toBeCloseTo(10);
    expect(y).toBeCloseTo(0);
    expect(z).toBeCloseTo(-10);
  });

  it("owns its buffers, so the body keeps its own when the ghost goes", () => {
    const body = new BufferGeometry();
    const corners = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]);
    body.setAttribute("position", new BufferAttribute(corners, 3));
    body.setAttribute("normal", new BufferAttribute(corners.slice(), 3));
    body.setIndex([0, 1, 2, 2, 1, 3]);
    body.userData["loftFaceStarts"] = new Uint32Array([0, 3, 6]);
    const ghost = ghostSurface(body, new Set([1]));
    expect(ghost?.getAttribute("position").count).toBe(3);
    expect(ghost?.getAttribute("position")).not.toBe(
      body.getAttribute("position"),
    );
    expect(ghost?.getAttribute("normal").count).toBe(3);
  });

  it("repeats the outline once per place", () => {
    const edges = new BufferGeometry();
    edges.setAttribute(
      "position",
      new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0]), 3),
    );
    const place = (x: number) =>
      placeMatrix(
        { ring: null },
        { ...at, offset: { x, y: 0, z: 0 }, angleDeg: 0 },
      );
    expect([...repeatSegments(edges, [place(5), place(9)])]).toEqual(
      [5, 0, -0, 6, 0, -0, 9, 0, -0, 10, 0, -0].map((n) => n + 0),
    );
  });
});

describe("which tint a scoped feature takes", () => {
  const row = (id: string, type: string, params: object) =>
    ({ id, name: id, feature: { type, params } }) as never;
  const scoped = (...ids: string[]) => ({
    scope: {
      kind: "features",
      features: ids.map((feature_id) => ({ kind: "feature", feature_id })),
    },
  });
  const rows = [
    row("boss", "extrude", { operation: "add" }),
    row("pocket", "extrude", { operation: "cut" }),
    row("hole", "hole", {}),
    row("holes", "pattern", scoped("hole", "pocket")),
    row("mixed", "pattern", scoped("hole", "boss")),
  ];

  it("reads cuts, holes and patterns of them as removed", () => {
    expect(rows.map((r: { id: string }) => scopeRemoves(r.id, rows))).toEqual([
      false,
      true,
      true,
      true,
      false,
    ]);
  });
});
