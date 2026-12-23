/**
 * The cut face as a pick target, on real three.js meshes: a 100 mm open box
 * with 10 mm walls, sectioned across its middle and looked at from the removed
 * side. Solid where the walls and floor are cut, air between them.
 */
import {
  BoxGeometry,
  BufferGeometry,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Ray,
  Raycaster,
  Vector3,
  type Camera,
  type Intersection,
} from "three";
import { mergeBufferGeometries as mergeGeometries } from "three-stdlib";
import { describe, expect, it } from "vitest";

import { edgesInBox } from "./boxEdges";
import { pointVisible, surfaceAt } from "./edgeBandProbe";
import { drawnSurfaceRaycast, faceColumnRaycast } from "./pickRaycast";
import { isSectionCapHit } from "./sectionCapHit";
import { visibleSpan } from "./sectionSpan";
import { castKept, clipPlaneOf } from "./sectionView";

const NONE = () => false;

function box(
  size: [number, number, number],
  at: [number, number, number],
): BufferGeometry {
  return new BoxGeometry(...size).translate(...at);
}

function meshOf(
  parts: BufferGeometry[],
  uncapped: (face: number | null | undefined) => boolean = NONE,
): Mesh {
  const mesh = new Mesh(mergeGeometries(parts)!, new MeshBasicMaterial());
  mesh.raycast = drawnSurfaceRaycast(NONE, uncapped);
  mesh.updateMatrixWorld();
  return mesh;
}

/** Two side walls and a floor, touching: x is width, y up, z toward us. */
const channel = () =>
  meshOf([
    box([10, 100, 100], [-45, 50, 0]),
    box([10, 100, 100], [45, 50, 0]),
    box([80, 10, 100], [0, 5, 0]),
  ]);

/** Removes z > 0. */
const clip = clipPlaneOf({
  point: [0, 0, 0],
  normal: [0, 0, 1],
  clearance: 0.001,
});

/** The nearest hit of a ray from (x, y) in front, looking straight back. */
function hitAt(mesh: Mesh, x: number, y: number): Intersection | undefined {
  const caster = new Raycaster(new Vector3(x, y, 500), new Vector3(0, 0, -1));
  const out: Intersection[] = [];
  castKept(caster, clip, () => mesh.raycast(caster, out));
  return out[0];
}

describe("the cut face stops a pick", () => {
  it("is hit where material is cut, and names no face", () => {
    const mesh = channel();
    for (const [x, y] of [
      [-45, 50],
      [45, 50],
      [0, 5],
      // On the floor's own triangle diagonal and dead centre.
      [-20, 5],
    ] as const) {
      const hit = hitAt(mesh, x, y);
      expect(hit !== undefined && isSectionCapHit(hit)).toBe(true);
      expect(hit?.faceIndex).toBeUndefined();
      expect(hit?.distance).toBeCloseTo(500, 2);
    }
  });

  it("is not hit through the air between the walls", () => {
    expect(hitAt(channel(), 0, 60)).toBeUndefined();
  });

  it("is not hit when a solid stands BEHIND the plane but clear of it", () => {
    const mesh = meshOf([box([20, 20, 20], [0, 0, -50])]);
    // Its centre is on both faces' diagonals: each crossing strikes twice.
    const hit = hitAt(mesh, 0, 0);
    expect(hit !== undefined && isSectionCapHit(hit)).toBe(false);
    expect(hit?.faceIndex).toBeTypeOf("number");
  });

  it("counts through two touching bodies", () => {
    const mesh = meshOf([
      box([20, 20, 60], [0, 0, 0]),
      box([20, 20, 20], [0, 0, -40]),
    ]);
    const hit = hitAt(mesh, 3, 4);
    expect(hit !== undefined && isSectionCapHit(hit)).toBe(true);
  });

  it("ignores a body the section leaves uncapped", () => {
    // The first box is triangles 0..11.
    const mesh = meshOf(
      [box([20, 20, 60], [0, 0, 0])],
      (face) => face != null && face < 12,
    );
    expect(hitAt(mesh, 3, 4)).toBeUndefined();
  });

  it("is no obstacle from the kept side", () => {
    const mesh = channel();
    const caster = new Raycaster();
    caster.ray.copy(new Ray(new Vector3(-45, 50, -500), new Vector3(0, 0, 1)));
    const out: Intersection[] = [];
    castKept(caster, clip, () => mesh.raycast(caster, out));
    expect(out[0]?.distance).toBeCloseTo(450, 3);
  });

  it("ends the Select Other column", () => {
    const mesh = channel();
    mesh.raycast = faceColumnRaycast(NONE, (i) => i ?? null);
    expect(hitAt(mesh, -45, 50)).toBeUndefined();
    // Unsectioned, the same ray lists the wall's faces.
    const caster = new Raycaster(
      new Vector3(-45, 50, 500),
      new Vector3(0, 0, -1),
    );
    const out: Intersection[] = [];
    mesh.raycast(caster, out);
    expect(out.length).toBeGreaterThan(0);
  });
});

const W = 1000;
const H = 800;
const cameras: [string, () => Camera][] = [
  ["perspective", () => new PerspectiveCamera(35, W / H, 1, 5000)],
  ["orthographic", () => new OrthographicCamera(-125, 125, 100, -100, 1, 5000)],
];

describe.each(cameras)("edges behind the cut face, %s", (_name, make) => {
  const setup = () => {
    const camera = make();
    camera.position.set(0, 50, 400);
    camera.lookAt(0, 50, 0);
    camera.updateMatrixWorld();
    const surface = channel();
    const see = (p: Vector3) => pointVisible(p, camera, H, surface, clip);
    return { camera, surface, see };
  };

  it("hides an edge behind the cut and keeps the one in the open", () => {
    const { see } = setup();
    expect(see(new Vector3(-45, 50, -50))).toBe(false);
    // The floor's back top edge, over the cut floor: in perspective clear of
    // the cut, in the front view exactly along its rim. Either way it is seen.
    expect(see(new Vector3(0, 10, -50))).toBe(true);
  });

  it("keeps an edge that runs along the cut face's own border", () => {
    const { see } = setup();
    // The inside corner of the left wall, on the plane's rim.
    expect(see(new Vector3(-40, 60, -0.01))).toBe(true);
  });

  it("the box leaves what is behind the cut, and does not start on it", () => {
    const { camera, surface } = setup();
    const px = (p: Vector3) => {
      const q = p.clone().project(camera);
      return { x: ((q.x + 1) / 2) * W, y: ((1 - q.y) / 2) * H };
    };
    const hidden = [new Vector3(-45, 30, -50), new Vector3(-45, 70, -50)];
    const [a, b] = hidden.map(px) as [
      { x: number; y: number },
      { x: number; y: number },
    ];
    const take = (c: typeof clip | null) =>
      edgesInBox(
        [{ index: 7, points: hidden }],
        { x0: b.x + 8, y0: b.y - 8, x1: a.x - 8, y1: a.y + 8 },
        "crossing",
        {
          camera,
          canvas: { left: 0, top: 0, right: W, bottom: H },
          surface,
          clip: c,
        },
      );
    expect(take(clip)).toEqual([]);
    const on = new Vector3(-45, 50, 0).project(camera);
    expect(surfaceAt(on.x, on.y, camera, surface, clip)).toBe(true);
    const off = new Vector3(0, 60, 0).project(camera);
    expect(surfaceAt(off.x, off.y, camera, surface, clip)).toBe(false);
  });
});

describe("visibleSpan", () => {
  it("measures the drawn bodies along the plane's normal", () => {
    const geometry = box([10, 20, 30], [5, 0, 0]);
    const base = {
      point: [1, 0, 0] as [number, number, number],
      normal: [1, 0, 0] as [number, number, number],
    };
    expect(visibleSpan(geometry, new Set(), base)).toEqual([-1, 9]);
  });
});
