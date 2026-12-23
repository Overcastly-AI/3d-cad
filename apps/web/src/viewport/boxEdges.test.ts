import {
  BoxGeometry,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Plane,
  Vector3,
  type Camera,
} from "three";
import { describe, expect, it } from "vitest";

import { edgesInBox, type BoxEdge, type BoxScene } from "./boxEdges";

const W = 1000;
const H = 800;
const TOP_FRONT = 0;
const TOP_BACK = 1;
const BOTTOM_BACK = 2;

/** A 100 mm plate, x -50..50, y 0..10, z -30..30; each edge two vertices. */
const edges: BoxEdge[] = [
  {
    index: TOP_FRONT,
    points: [new Vector3(-50, 10, 30), new Vector3(50, 10, 30)],
  },
  {
    index: TOP_BACK,
    points: [new Vector3(-50, 10, -30), new Vector3(50, 10, -30)],
  },
  {
    index: BOTTOM_BACK,
    points: [new Vector3(-50, 0, -30), new Vector3(50, 0, -30)],
  },
];

function setup(camera: Camera, clip: Plane | null = null): BoxScene {
  camera.position.set(0, 120, 160);
  camera.lookAt(0, 5, 0);
  camera.updateMatrixWorld();
  const surface = new Mesh(
    new BoxGeometry(100, 10, 60),
    new MeshBasicMaterial(),
  );
  surface.position.set(0, 5, 0);
  surface.updateMatrixWorld();
  return {
    camera,
    canvas: { left: 0, top: 0, right: W, bottom: H },
    surface,
    clip,
  };
}

const cameras: [string, () => Camera][] = [
  ["perspective", () => new PerspectiveCamera(35, W / H, 1, 5000)],
  ["orthographic", () => new OrthographicCamera(-75, 75, 60, -60, 1, 5000)],
];

/** A box round x = a..b of the line y, z, drawn from a to b. */
function boxOver(scene: BoxScene, a: number, b: number, y: number, z: number) {
  const px = (x: number) => {
    const p = new Vector3(x, y, z).project(scene.camera);
    return { x: ((p.x + 1) / 2) * W, y: ((1 - p.y) / 2) * H };
  };
  const from = px(a);
  const to = px(b);
  return { x0: from.x, y0: from.y - 5, x1: to.x, y1: to.y + 5 };
}

describe.each(cameras)("edgesInBox — %s", (_name, make) => {
  it("a crossing over a QUARTER of a straight edge takes it", () => {
    const scene = setup(make());
    // Clear of both vertices and of the midpoint, on either side of it.
    for (const [a, b] of [
      [-15, -35],
      [35, 15],
    ] as const)
      expect(
        edgesInBox(edges, boxOver(scene, a, b, 10, 30), "crossing", scene),
      ).toEqual([TOP_FRONT]);
  });

  it("a window over the same quarter does not: the edge is not inside", () => {
    const scene = setup(make());
    expect(
      edgesInBox(edges, boxOver(scene, -35, -15, 10, 30), "window", scene),
    ).toEqual([]);
  });

  it("an edge hidden behind the body is not taken", () => {
    const scene = setup(make());
    expect(
      edgesInBox(edges, boxOver(scene, -15, -35, 0, -30), "crossing", scene),
    ).toEqual([]);
  });

  it("an edge visible only over part of the box is taken", () => {
    const scene = setup(make());
    // A wall hides x < -20 of the front edge from this camera.
    const wall = new Mesh(new BoxGeometry(80, 80, 1), new MeshBasicMaterial());
    wall.position.set(-60, 40, 40);
    (scene.surface as Mesh).attach(wall);
    wall.updateMatrixWorld();
    const plate = scene.surface as Mesh;
    const own = plate.raycast.bind(plate);
    plate.raycast = (raycaster, out) => {
      own(raycaster, out);
      wall.raycast(raycaster, out);
    };
    const take = (a: number, b: number) =>
      edgesInBox(
        [edges[TOP_FRONT]!],
        boxOver(scene, a, b, 10, 30),
        "crossing",
        scene,
      );
    expect(take(-30, -45)).toEqual([]);
    expect(take(-10, -45)).toEqual([TOP_FRONT]);
  });

  it("what the section removed is not taken; the kept part still is", () => {
    // Keep x > 0.
    const scene = setup(make(), new Plane(new Vector3(1, 0, 0), 0));
    const over = (a: number, b: number) =>
      edgesInBox(edges, boxOver(scene, a, b, 10, 30), "crossing", scene);
    expect(over(-15, -35)).toEqual([]);
    expect(over(35, 15)).toEqual([TOP_FRONT]);
  });
});
