/**
 * The band's hit-test against REAL three.js objects: a `LineSegments2` band
 * and a surface mesh, raycast exactly as `EdgeBandLayer` does.
 *
 * The case is the review finding on EDGE-MARK-OVERLAP, reproduced from the
 * reviewer's scratch test: the front wall of a thin-walled box (outer face
 * z = 30, inner face z = 28, rim at y = 40) seen from just BELOW the rim. The
 * inner rim is behind the outer wall face there, but the body-scale occlusion
 * bias (2.69 mm on this box) is wider than the 2 mm wall, so the bias alone
 * let the hidden inner rim beat the visible outer one on screen distance.
 */
import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Plane,
  Vector3,
} from "three";
import type { Camera, Intersection, Raycaster } from "three";
import {
  LineMaterial,
  LineSegments2,
  LineSegmentsGeometry,
} from "three-stdlib";
import { describe, expect, it } from "vitest";

import { bandRadius, EDGE_BAND_WIDTH_PX, edgeOcclusionBias } from "./edgeBand";
import {
  pointVisible,
  resolveBandAt,
  stackAt,
  surfaceAt,
  type BandProbeTargets,
} from "./edgeBandProbe";
import { isRemoved } from "./sectionView";

const W = 1280;
const H = 800;
const OUTER = 0;
const INNER = 1;

function scene(cameraY: number, pose?: Camera): BandProbeTargets {
  // Y up. Outer rim edge on the outer face (z = 30), inner rim on z = 28.
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions([-40, 40, 30, 40, 40, 30, -38, 40, 28, 38, 40, 28]);
  const material = new LineMaterial({ linewidth: EDGE_BAND_WIDTH_PX });
  material.resolution.set(W, H);
  const band = new LineSegments2(geometry, material);
  band.updateMatrixWorld();

  // The drawn surface: the outer front face, the rim face, and the inner face.
  const skin = new BufferGeometry();
  skin.setAttribute(
    "position",
    new Float32BufferAttribute(
      [
        ...[-40, 0, 30, 40, 0, 30, 40, 40, 30],
        ...[-40, 0, 30, 40, 40, 30, -40, 40, 30],
        ...[-40, 40, 28, 40, 40, 28, 40, 40, 30],
        ...[-40, 40, 28, 40, 40, 30, -40, 40, 30],
        ...[-38, 0, 28, 38, 0, 28, 38, 40, 28],
        ...[-38, 0, 28, 38, 40, 28, -38, 40, 28],
      ],
      3,
    ),
  );
  const surface = new Mesh(skin, new MeshBasicMaterial({ side: DoubleSide }));
  surface.updateMatrixWorld();

  const corners: [number, number, number][] = [];
  for (const x of [-40, 40])
    for (const y of [0, 40]) for (const z of [-30, 30]) corners.push([x, y, z]);

  const camera = pose ?? new PerspectiveCamera(35, W / H, 1, 5000);
  if (pose === undefined) {
    camera.position.set(0, cameraY, 160);
    camera.lookAt(0, 30, 0);
  }
  camera.updateMatrixWorld();

  return {
    camera,
    width: W,
    height: H,
    band,
    surface,
    edgeOfSegment: Uint32Array.from([OUTER, INNER]),
    bias: edgeOcclusionBias(bandRadius(corners)),
  };
}

/** Screen row (CSS px) of a scene point. */
function rowOf(targets: BandProbeTargets, y: number, z: number): number {
  const q = new Vector3(0, y, z).project(targets.camera);
  return ((1 - q.y) / 2) * H;
}

/** Resolve at column x = centre, screen row `py`. */
function at(targets: BandProbeTargets, py: number): number | null {
  return resolveBandAt(0, 1 - (2 * py) / H, targets);
}

describe("resolveBandAt — a hidden edge never beats the visible one", () => {
  it("the fixture's bias really is wider than the wall (the premise)", () => {
    expect(scene(36).bias).toBeGreaterThan(2);
  });

  for (const cameraY of [30, 36, 38]) {
    it(`from below the rim (camera y = ${cameraY}), every row in the outer rim's corridor picks the outer rim`, () => {
      const t = scene(cameraY);
      const outer = rowOf(t, 40, 30);
      const wrong: string[] = [];
      let rows = 0;
      // Every cursor row inside the outer rim's corridor (a pixel short of
      // its 12 px edge), where the hidden inner rim is ALSO in the corridor
      // and nearer the cursor on half of them.
      for (
        let py = Math.ceil(outer - 11);
        py <= Math.floor(outer + 11);
        py += 1
      ) {
        rows += 1;
        const pick = at(t, py);
        if (pick !== OUTER) wrong.push(`row ${py}: ${pick}`);
      }
      expect(rows).toBeGreaterThan(20);
      expect(wrong).toEqual([]);
    });
  }

  it("from ABOVE, the cursor on either rim picks that rim (the fix still holds)", () => {
    const t = scene(90);
    expect(at(t, Math.round(rowOf(t, 40, 30)))).toBe(OUTER);
    expect(at(t, Math.round(rowOf(t, 40, 28)))).toBe(INNER);
  });
});

/**
 * EDGE-HIDDEN-LONE, the reviewer's pose: ORTHOGRAPHIC, 20 px/mm, looking at
 * the rim from `degrees` below it. The inner rim is 2 mm / cos(30) = 2.31 mm
 * behind the outer face along the view, inside the 2.69 mm slack, and over a
 * ~20 px strip of the face it is the ONLY edge in the corridor.
 */
function orthoBelow(degrees: number): OrthographicCamera {
  const camera = new OrthographicCamera(
    -W / 2 / 10,
    W / 2 / 10,
    H / 2 / 10,
    -H / 2 / 10,
    1,
    20000,
  );
  camera.zoom = 2; // 10 px per unit at zoom 1, so 20 px/mm
  camera.updateProjectionMatrix();
  const r = (-degrees * Math.PI) / 180;
  camera.position.set(0, 40 + 500 * Math.sin(r), 500 * Math.cos(r));
  camera.lookAt(0, 40, 0);
  return camera;
}

describe("resolveBandAt — a LONE hidden edge is refused (EDGE-HIDDEN-LONE)", () => {
  for (const degrees of [30, 60]) {
    it(`orthographic, ${degrees} degrees below the rim: no row over the outer face picks the hidden inner rim`, () => {
      const t = scene(0, orthoBelow(degrees));
      const outer = rowOf(t, 40, 30);
      const inner = rowOf(t, 40, 28);
      const hidden: number[] = [];
      let outerRows = 0;
      for (
        let py = Math.floor(Math.min(outer, inner)) - 14;
        py <= Math.ceil(Math.max(outer, inner)) + 14;
        py += 1
      ) {
        const pick = at(t, py);
        if (pick === INNER) hidden.push(py);
        if (pick === OUTER) outerRows += 1;
      }
      expect(hidden).toEqual([]);
      // Non-vacuity: the visible outer rim still answers its corridor.
      expect(outerRows).toBeGreaterThan(15);
    });
  }
});

describe("stackAt — Select Other lists everything under the cursor", () => {
  it("names the visible rim AND the hidden one behind it, nearest first", () => {
    const t = scene(36);
    const row = rowOf(t, 40, 30);
    const ndcY = 1 - (2 * row) / H;
    // The pick resolves to the outer rim; the stack still offers the inner.
    expect(resolveBandAt(0, ndcY, t)).toBe(OUTER);
    const stack = stackAt(0, ndcY, t, null);
    expect(stack.map((e) => (e.kind === "edge" ? e.index : -1))).toEqual([
      OUTER,
      INNER,
    ]);
  });

  it("adds every face the ray pierces, once each, in depth order", () => {
    const t = scene(36);
    const row = rowOf(t, 20, 30);
    const ndcY = 1 - (2 * row) / H;
    const stack = stackAt(0, ndcY, t, (raycaster, out) => {
      // A stand-in column: the outer face (ordinal 0) then the inner (1).
      const hits = raycaster.intersectObject(t.surface as Mesh, false);
      for (const hit of hits) {
        hit.index =
          hit.faceIndex !== undefined && hit.faceIndex! < 2
            ? 0
            : hit.faceIndex! < 4
              ? 2
              : 1;
        out.push(hit);
      }
    });
    const faces = stack.filter((e) => e.kind === "face");
    expect(faces.map((e) => (e.kind === "face" ? e.ordinal : -1))).toEqual([
      0, 1,
    ]);
    expect(
      stack.every((e, i) => i === 0 || stack[i - 1]!.distance <= e.distance),
    ).toBe(true);
  });
});

/**
 * SECTION VIEW: the band is a `LineSegments2`, which ignores the raycaster's
 * near/far, so the section's narrowed pick ray cannot stop it. The probe
 * itself must refuse what the section removed. Here the cut at z = 29 removes
 * the outer wall face and the outer rim (z > 29) and keeps the inner ones.
 */
describe("resolveBandAt — nothing the section removed is pickable", () => {
  const clip = new Plane(new Vector3(0, 0, -1), 29);

  it("the clip removes the outer rim and keeps the inner (the premise)", () => {
    expect(isRemoved(clip, new Vector3(0, 40, 30))).toBe(true);
    expect(isRemoved(clip, new Vector3(0, 40, 28))).toBe(false);
  });

  it("the cursor on the removed outer rim picks nothing, from above", () => {
    const t = scene(90);
    const outer = Math.round(rowOf(t, 40, 30));
    expect(at(t, outer)).toBe(OUTER);
    const sectioned = { ...t, clip };
    // Every row the outer rim's corridor covers: never the removed rim.
    for (let py = outer - 11; py <= outer + 11; py += 1) {
      expect(at(sectioned, py)).not.toBe(OUTER);
    }
  });

  it("from below the rim, where only the removed wall stood, nothing is picked", () => {
    for (const cameraY of [30, 36, 38]) {
      const t = { ...scene(cameraY), clip };
      const outer = Math.round(rowOf(t, 40, 30));
      for (let py = outer - 11; py <= outer + 11; py += 1) {
        expect(at(t, py)).not.toBe(OUTER);
      }
    }
  });

  it("the kept inner rim still picks, and the removed wall no longer hides it", () => {
    const t = { ...scene(90), clip };
    expect(at(t, Math.round(rowOf(t, 40, 28)))).toBe(INNER);
    // Without the section the inner rim is behind the outer wall from below;
    // with the wall cut away it is in plain view and picks.
    const below = { ...scene(36), clip };
    expect(at(below, Math.round(rowOf(below, 40, 28)))).toBe(INNER);
  });

  it("a null clip is the unsectioned probe", () => {
    const t = scene(90);
    const outer = Math.round(rowOf(t, 40, 30));
    expect(at({ ...t, clip: null }, outer)).toBe(at(t, outer));
  });
});

/**
 * The part's own surface reports ONE hit, its nearest (`drawnSurfaceRaycast`),
 * so these use one that does too: filtering afterwards would lose the kept
 * wall behind a removed one.
 */
describe("Select Other and the box ignore what the section removed", () => {
  const clip = new Plane(new Vector3(0, 0, -1), 29);
  const nearestOnly = (t: BandProbeTargets): BandProbeTargets => {
    const surface = t.surface as Mesh;
    surface.raycast = function (raycaster, out) {
      const all: Parameters<Mesh["raycast"]>[1] = [];
      Mesh.prototype.raycast.call(this, raycaster, all);
      all.sort((a, b) => a.distance - b.distance);
      if (all[0] !== undefined) out.push(all[0]);
    };
    return t;
  };

  it("stackAt lists neither the removed rim nor the removed wall", () => {
    const t = scene(36);
    const ndcY = 1 - (2 * rowOf(t, 40, 30)) / H;
    const column = (raycaster: Raycaster, out: Intersection[]) => {
      for (const hit of raycaster.intersectObject(t.surface as Mesh, false)) {
        hit.index = (hit.faceIndex ?? 0) < 2 ? 0 : 1;
        out.push(hit);
      }
    };
    const edges = stackAt(0, ndcY, { ...t, clip }, null);
    expect(edges.map((e) => (e.kind === "edge" ? e.index : -1))).toEqual([
      INNER,
    ]);
    const wallY = 1 - (2 * rowOf(t, 20, 30)) / H;
    const ordinals = (targets: BandProbeTargets) =>
      stackAt(0, wallY, targets, column).map((e) =>
        e.kind === "face" ? e.ordinal : -1,
      );
    expect(ordinals(t)).toEqual([0, 1]);
    expect(ordinals({ ...t, clip })).toEqual([1]);
    // The narrowed ray is restored: the next unsectioned probe sees it all.
    expect(ordinals(t)).toEqual([0, 1]);
  });

  it("pointVisible: a removed point is not, a point it uncovered is", () => {
    const t = nearestOnly(scene(36));
    const inner = new Vector3(0, 20, 28);
    const see = (p: Vector3, c: Plane | null) =>
      pointVisible(p, t.camera, H, t.surface, c);
    expect(see(new Vector3(0, 20, 30), clip)).toBe(false);
    expect(see(inner, null)).toBe(false);
    expect(see(inner, clip)).toBe(true);
    // Behind the KEPT wall it stays hidden once the removed one is gone.
    expect(see(new Vector3(0, 20, 0), clip)).toBe(false);
  });

  it("surfaceAt: a box may start where only removed material stood", () => {
    const t = nearestOnly(scene(36));
    const at39 = new Vector3(39, 20, 30).project(t.camera);
    const on = (c: Plane | null) =>
      surfaceAt(at39.x, at39.y, t.camera, t.surface, c);
    expect(on(null)).toBe(true);
    // x = 39 is off the inner wall (it ends at 38), so nothing is left there.
    expect(on(clip)).toBe(false);
  });
});
