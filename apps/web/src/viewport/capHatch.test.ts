import {
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Texture,
  Vector3,
} from "three";
import { expect, it } from "vitest";

import { HATCH_TILE_MM, hatchLines } from "./capHatch";

it("finds the hatch lines the cut face is drawn with, wherever it lies", () => {
  const map = new Texture();
  map.repeat.set(3, 3);
  const cap = new Mesh(
    new PlaneGeometry(3 * HATCH_TILE_MM, 3 * HATCH_TILE_MM),
    new MeshBasicMaterial({ map }),
  );
  cap.position.set(40, -7, 12);
  cap.rotation.set(0.3, 1.1, -0.4);
  const turned = new Group();
  turned.rotation.y = 0.8;
  turned.add(cap);
  turned.updateMatrixWorld(true);
  const lines = hatchLines(cap);
  const at = (x: number, y: number) => {
    const p = new Vector3(x, y, 0).applyMatrix4(
      new Matrix4().copy(cap.matrixWorld),
    );
    return p.x * lines.x + p.y * lines.y + p.z * lines.z + lines.w;
  };
  // A line runs through the tile's lower left corner, and up to the right.
  expect(at(-30, -30)).toBeCloseTo(0);
  expect(at(17, 17)).toBeCloseTo(0);
  // Eight lines to a tile.
  expect(Math.abs(at(-30 + HATCH_TILE_MM, -30))).toBeCloseTo(8);
});
