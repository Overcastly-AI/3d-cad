import { BufferAttribute, BufferGeometry } from "three";
import { describe, expect, it } from "vitest";

import type { OverlayEdge, Vec3 } from "../api/measure";
import {
  edgeFaceOrdinals,
  edgeLoop,
  faceEdgeIndices,
  loopAtEdge,
} from "./faceEdges";

type P = [number, number, number];

/** OCCT (x, y, z) → scene (x, z, -y), as the GLB bakes it. */
const scene = (p: P): number[] => [p[0], p[2], -p[1]];
const v = (p: P): Vec3 => ({ x: p[0], y: p[1], z: p[2] });

/** A mesh from OCCT-space faces, each a list of triangles; one group per face. */
function mesh(faces: P[][][]): BufferGeometry {
  const positions: number[] = [];
  const index: number[] = [];
  const geometry = new BufferGeometry();
  let start = 0;
  faces.forEach((tris, ordinal) => {
    for (const tri of tris) {
      for (const p of tri) {
        index.push(positions.length / 3);
        positions.push(...scene(p));
      }
    }
    geometry.addGroup(start, tris.length * 3, ordinal);
    start += tris.length * 3;
  });
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(positions), 3),
  );
  geometry.setIndex(index);
  return geometry;
}

const quad = (a: P, b: P, c: P, d: P): P[][] => [
  [a, b, c],
  [a, c, d],
];

function line(a: P, b: P): OverlayEdge {
  const mid: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  return {
    kind: "line",
    start: v(a),
    end: v(b),
    polyline: [v(a), v(b)],
    signature: {
      subshape_type: "edge",
      curve: "line",
      end_a: v(a),
      end_b: v(b),
      midpoint: v(mid),
      length_mm: Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
    },
  } as OverlayEdge;
}

/*
 * A 10 mm cube whose TOP face has a square 4..6 hole through it. Face 0 is the
 * top (an annulus of eight triangles), 1 the bottom, 2..5 the sides, 6..9 the
 * hole's walls.
 */
const c = (x: number, y: number, z: number): P => [x, y, z];
const top = [
  ...quad(c(0, 0, 10), c(10, 0, 10), c(6, 4, 10), c(4, 4, 10)),
  ...quad(c(10, 0, 10), c(10, 10, 10), c(6, 6, 10), c(6, 4, 10)),
  ...quad(c(10, 10, 10), c(0, 10, 10), c(4, 6, 10), c(6, 6, 10)),
  ...quad(c(0, 10, 10), c(0, 0, 10), c(4, 4, 10), c(4, 6, 10)),
];
const geometry = mesh([
  top,
  quad(c(0, 0, 0), c(0, 10, 0), c(10, 10, 0), c(10, 0, 0)),
  quad(c(0, 0, 0), c(10, 0, 0), c(10, 0, 10), c(0, 0, 10)),
  quad(c(10, 0, 0), c(10, 10, 0), c(10, 10, 10), c(10, 0, 10)),
  quad(c(10, 10, 0), c(0, 10, 0), c(0, 10, 10), c(10, 10, 10)),
  quad(c(0, 10, 0), c(0, 0, 0), c(0, 0, 10), c(0, 10, 10)),
  quad(c(4, 4, 0), c(6, 4, 0), c(6, 4, 10), c(4, 4, 10)),
  quad(c(6, 4, 0), c(6, 6, 0), c(6, 6, 10), c(6, 4, 10)),
  quad(c(6, 6, 0), c(4, 6, 0), c(4, 6, 10), c(6, 6, 10)),
  quad(c(4, 6, 0), c(4, 4, 0), c(4, 4, 10), c(4, 6, 10)),
]);

const square = (lo: number, hi: number, z: number): OverlayEdge[] => [
  line(c(lo, lo, z), c(hi, lo, z)),
  line(c(hi, lo, z), c(hi, hi, z)),
  line(c(hi, hi, z), c(lo, hi, z)),
  line(c(lo, hi, z), c(lo, lo, z)),
];

// 0..3 top outer rim, 4..7 hole rim on top, 8..11 bottom outer, 12..15
// verticals, 16 the hole's front vertical.
const edges: OverlayEdge[] = [
  ...square(0, 10, 10),
  ...square(4, 6, 10),
  ...square(0, 10, 0),
  line(c(0, 0, 0), c(0, 0, 10)),
  line(c(10, 0, 0), c(10, 0, 10)),
  line(c(10, 10, 0), c(10, 10, 10)),
  line(c(0, 10, 0), c(0, 10, 10)),
  line(c(4, 4, 0), c(4, 4, 10)),
];

describe("faceEdgeIndices", () => {
  it("a face with a hole is bounded by its rim AND the hole's rim", () => {
    expect(faceEdgeIndices(geometry, 0, edges)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7,
    ]);
  });

  it("a side face takes its four edges, not those touching it at a corner", () => {
    expect(faceEdgeIndices(geometry, 2, edges)).toEqual([0, 8, 12, 13]);
  });

  it("leaves out a seam, an edge lying on that one face only", () => {
    const seam = line(c(5, 4, 0), c(5, 4, 10));
    expect(faceEdgeIndices(geometry, 6, [...edges, seam])).toEqual([4, 16]);
  });

  it("an ordinal outside the mesh has no edges", () => {
    expect(faceEdgeIndices(geometry, 99, edges)).toEqual([]);
  });

  it("tolerates a curved edge sagging off the inscribed triangles", () => {
    // Top-face rim edge with its midpoint bowed 0.1 mm outward (chord sag).
    const bowed = line(c(0, 0, 10), c(10, 0, 10));
    bowed.signature = { ...bowed.signature, midpoint: v(c(5, -0.1, 10)) };
    expect(faceEdgeIndices(geometry, 0, [bowed])).toEqual([0]);
    // ...but not a midpoint a whole millimetre off the face.
    const off = line(c(0, 0, 10), c(10, 0, 10));
    off.signature = { ...off.signature, midpoint: v(c(5, -1, 10)) };
    expect(faceEdgeIndices(geometry, 0, [off])).toEqual([]);
  });
});

describe("edgeFaceOrdinals", () => {
  it("names the two faces an edge lies between", () => {
    expect(edgeFaceOrdinals(geometry, edges[0] as OverlayEdge)).toEqual([0, 2]);
    expect(edgeFaceOrdinals(geometry, edges[4] as OverlayEdge)).toEqual([0, 6]);
  });
});

describe("edgeLoop / loopAtEdge", () => {
  const topEdges = faceEdgeIndices(geometry, 0, edges);

  it("the outer rim and the hole rim are separate loops", () => {
    expect(edgeLoop(edges, topEdges, 1)).toEqual([0, 1, 2, 3]);
    expect(edgeLoop(edges, topEdges, 6)).toEqual([4, 5, 6, 7]);
  });

  it("takes the loop on the face under the pointer", () => {
    // Front-top edge: on the top face its loop is the rim; on the front face
    // it is the front face's four edges.
    expect(loopAtEdge(geometry, edges, 0, 0)).toEqual([0, 1, 2, 3]);
    expect(loopAtEdge(geometry, edges, 0, 2)).toEqual([0, 8, 12, 13]);
  });

  it("falls back to the first face the edge bounds", () => {
    expect(loopAtEdge(geometry, edges, 5, null)).toEqual([4, 5, 6, 7]);
    expect(loopAtEdge(geometry, edges, 5, 3)).toEqual([4, 5, 6, 7]);
  });
});
