/** The body under a click, on two real blocks one behind the other. */
import {
  BoxGeometry,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Scene,
} from "three";
import { mergeBufferGeometries as mergeGeometries } from "three-stdlib";
import { expect, it } from "vitest";

import { hitBody } from "./bodyProbe";
import { drawnSurfaceRaycast } from "./pickRaycast";
import { clipPlaneOf } from "./sectionView";

/** Each block is one face here, so a face's number is its block's. */
const FRONT = 0;
const BACK = 1;

/** Looking back along Z at blocks from z 60 to 100 and from 0 to 40. */
function probe() {
  const geometry = mergeGeometries(
    [
      new BoxGeometry(40, 40, 40).translate(0, 0, 80),
      new BoxGeometry(40, 40, 40).translate(0, 0, 20),
    ],
    true,
  )!;
  const body = new Mesh(geometry, new MeshBasicMaterial());
  body.name = "model-body";
  body.raycast = drawnSurfaceRaycast(() => false);
  body.updateMatrixWorld();
  const scene = new Scene();
  scene.add(body);
  const camera = new OrthographicCamera(-50, 50, 50, -50, 1, 1000);
  camera.position.z = 500;
  const canvas = {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
  } as unknown as HTMLElement;
  /** What is hit at a pixel with everything beyond *cut* removed. */
  return (x: number, y: number, cut: number | null = null) =>
    hitBody(
      scene,
      camera,
      canvas,
      x,
      y,
      cut === null
        ? null
        : clipPlaneOf({ point: [0, 0, cut], normal: [0, 0, 1] }),
    );
}

it("is the front one, and nothing beside it", () => {
  const at = probe();
  expect(at(45, 52)).toEqual({ face: FRONT, bodyFace: FRONT });
  expect(at(2, 2)).toBeNull();
});

it("with a section on, is the one that is drawn there", () => {
  const at = probe();
  // Beyond both blocks: nothing is cut away.
  expect(at(45, 52, 200)).toEqual({ face: FRONT, bodyFace: FRONT });
  // Between them: the front one is gone.
  expect(at(45, 52, 50)).toEqual({ face: BACK, bodyFace: BACK });
  // In front of neither.
  expect(at(45, 52, -10)).toBeNull();
});

it("on a cut face, is the body that is cut and no face of it", () => {
  const at = probe();
  expect(at(45, 52, 75)).toEqual({ face: null, bodyFace: FRONT });
  expect(at(45, 52, 20)).toEqual({ face: null, bodyFace: BACK });
});
