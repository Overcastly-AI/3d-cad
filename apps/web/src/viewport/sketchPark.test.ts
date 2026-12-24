import { Box3, OrthographicCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import {
  offsetBasis,
  originBasis,
  type SketchPlaneSpec,
} from "../sketch/plane";
import { orthoFrustum } from "./projection";
import { sketchPark, type SketchPark } from "./sketchPark";

const canvas = { x: 0, y: 0, width: 1280, height: 700 };
/** The panels cover the left third. */
const free = { x: 400, y: 0, width: 880, height: 600 };
const framing = { canvas, free };
const XY = { kind: "datum", plane: "XY" } as unknown as SketchPlaneSpec;
const face = (area: number) =>
  ({ kind: "on_face", signature: { area_mm2: area } }) as SketchPlaneSpec;
const box = (min: number[], max: number[]) =>
  new Box3(
    new Vector3(...(min as [number, number, number])),
    new Vector3(...(max as [number, number, number])),
  );

/** Canvas pixels of a scene point through the camera a park describes. */
function project(park: SketchPark, at: Vector3) {
  const f = orthoFrustum(canvas.width, canvas.height);
  const camera = new OrthographicCamera(f.left, f.right, f.top, f.bottom);
  camera.near = park.near;
  camera.far = park.far;
  camera.zoom = park.zoom;
  camera.position.set(...park.position);
  camera.up.set(...park.up);
  camera.lookAt(...park.target);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const ndc = at.clone().project(camera);
  return {
    x: ((ndc.x + 1) / 2) * canvas.width,
    y: ((1 - ndc.y) / 2) * canvas.height,
    z: ndc.z,
  };
}

function corners(b: Box3): Vector3[] {
  return [0, 1, 2, 3, 4, 5, 6, 7].map(
    (i) =>
      new Vector3(
        i & 1 ? b.max.x : b.min.x,
        i & 2 ? b.max.y : b.min.y,
        i & 4 ? b.max.z : b.min.z,
      ),
  );
}

describe("sketchPark", () => {
  const basis = originBasis("XY");

  it("an empty part opens on the plane's own sheet, about its origin", () => {
    const park = sketchPark(XY, basis, new Box3(), framing, canvas.height);
    expect(park.target).toEqual([0, 0, 0]);
    expect(park.halfHeightMm).toBeCloseTo(61.875, 2);
  });

  it("keeps that sheet for a part that fits in it", () => {
    const small = box([0, 0, 0], [20, 10, 20]);
    const park = sketchPark(XY, basis, small, framing, canvas.height);
    expect(park.target).toEqual([0, 0, 0]);
  });

  it.each([
    ["far from the origin", box([400, 0, -300], [700, 40, -200])],
    ["on both sides of the plane", box([-300, -500, -90], [300, 500, 90])],
  ])("a part %s is framed clear of the panels", (_, part) => {
    for (const plane of [basis, offsetBasis("XY", 80, false)]) {
      const park = sketchPark(XY, plane, part, framing, canvas.height);
      for (const corner of corners(part)) {
        const at = project(park, corner);
        expect(at.x).toBeGreaterThan(free.x);
        expect(at.x).toBeLessThan(free.x + free.width);
        expect(at.y).toBeGreaterThan(free.y);
        expect(at.y).toBeLessThan(free.y + free.height);
        // Inside the clip slab, in front of the plane or behind it.
        expect(Math.abs(at.z)).toBeLessThan(1);
      }
    }
  });

  it("draws a body edge where the sketch has it, whatever its depth", () => {
    const part = box([-200, 0, -100], [200, 90, 100]);
    const park = sketchPark(XY, basis, part, framing, canvas.height);
    const near = project(park, new Vector3(200, 90, 100));
    const far = project(park, new Vector3(200, 90, -100));
    expect(near.x).toBeCloseTo(far.x, 6);
    expect(near.y).toBeCloseTo(far.y, 6);
  });

  it("a small boss on a big plate keeps the face's own frame", () => {
    const plate = box([-200, 0, -200], [200, 10, 200]);
    const boss = sketchPark(face(400), basis, plate, framing, canvas.height);
    expect(boss.target).toEqual([0, 0, 0]);
    expect(boss.halfHeightMm).toBeLessThan(20);
    const whole = sketchPark(
      face(160000),
      basis,
      plate,
      framing,
      canvas.height,
    );
    expect(whole.halfHeightMm).toBeGreaterThan(200);
  });
});
