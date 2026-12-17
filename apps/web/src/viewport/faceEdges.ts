/**
 * WHICH EDGES BOUND A FACE, AND WHICH EDGES CLOSE A LOOP — answered on the
 * client from the geometry already on screen (EDGE-LOOP-SELECT).
 *
 * Fusion 360's fillet takes a FACE as well as an edge: click the top of a box
 * and its four rim edges round. And a double-click on an edge takes the whole
 * loop that edge belongs to. Both need face→edge adjacency, which `/overlay`
 * does not send as such: `EdgeSignature.adjacent_faces` exists only for an edge
 * between two planar faces, so the circle where a bore meets the top face has
 * none. So the answer is geometric, from the mesh the pick already raycasts.
 *
 * An edge BOUNDS a face when every sample point of the edge (its two exact
 * vertices, its curve midpoint, and points along its polyline) lies on that
 * face's triangles, to within {@link FACE_EDGE_TOL_MM}. The tolerance exists for
 * one reason: the face's triangulation boundary is a polygon INSCRIBED in a
 * curved edge, so a point of the true curve can sit off the triangles by up to
 * the mesh's chord sag (`MESH_LINEAR_DEFLECTION_MM`). A straight edge sits on
 * them exactly. An edge that merely TOUCHES the face at a vertex fails on its
 * midpoint and is not counted.
 *
 * The pick still stores the edges' stable signatures; nothing here is
 * persisted. The face ordinal and edge index are transient lookups into the
 * mesh and overlay on screen, the same way a click on an edge is.
 *
 * Pure and node-testable (the `unit` vitest project).
 */
import type { BufferGeometry } from "three";

import type { OverlayEdge, Vec3 } from "../api/measure";
import { MESH_LINEAR_DEFLECTION_MM } from "../api/client";
import { occtToScene } from "../measure/geometry";
import { faceCount, faceStarts } from "./glbGeometry";

/** Chord sag of the mesh plus margin for float32 positions. */
export const FACE_EDGE_TOL_MM = MESH_LINEAR_DEFLECTION_MM * 1.5;

/** Two edge endpoints closer than this are one B-rep vertex. */
const VERTEX_TOL_MM = 1e-3;

/** One face's triangles (9 floats each) and their bounding box. */
interface FaceTriangles {
  tris: Float32Array;
  min: [number, number, number];
  max: [number, number, number];
}

type P3 = readonly [number, number, number];

/** Each mesh's faces, unpacked once (a mesh is replaced, never mutated). */
const cache = new WeakMap<BufferGeometry, Map<number, FaceTriangles | null>>();

function faceTriangles(
  geometry: BufferGeometry,
  ordinal: number,
): FaceTriangles | null {
  let faces = cache.get(geometry);
  if (faces === undefined) {
    faces = new Map();
    cache.set(geometry, faces);
  }
  if (faces.has(ordinal)) return faces.get(ordinal) ?? null;
  const unpacked = unpackFace(geometry, ordinal);
  faces.set(ordinal, unpacked);
  return unpacked;
}

function unpackFace(
  geometry: BufferGeometry,
  ordinal: number,
): FaceTriangles | null {
  const index = geometry.getIndex();
  const position = geometry.getAttribute("position");
  const starts = faceStarts(geometry);
  if (index === null || position === undefined) return null;
  if (ordinal < 0 || ordinal + 1 >= starts.length) return null;
  const begin = starts[ordinal] as number;
  const end = starts[ordinal + 1] as number;
  if (end - begin < 3) return null;
  const out = new Float32Array((end - begin) * 3);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  const source = index.array;
  for (let i = begin, o = 0; i < end; i += 1, o += 3) {
    const v = source[i] as number;
    const x = position.getX(v);
    const y = position.getY(v);
    const z = position.getZ(v);
    out[o] = x;
    out[o + 1] = y;
    out[o + 2] = z;
    if (x < min[0]) min[0] = x;
    if (y < min[1]) min[1] = y;
    if (z < min[2]) min[2] = z;
    if (x > max[0]) max[0] = x;
    if (y > max[1]) max[1] = y;
    if (z > max[2]) max[2] = z;
  }
  return { tris: out, min, max };
}

/** Squared distance from `p` to triangle `abc` (Ericson, RTCD §5.1.5). */
function pointTriangleDistSq(p: P3, t: Float32Array, o: number): number {
  const ax = t[o] as number;
  const ay = t[o + 1] as number;
  const az = t[o + 2] as number;
  const abx = (t[o + 3] as number) - ax;
  const aby = (t[o + 4] as number) - ay;
  const abz = (t[o + 5] as number) - az;
  const acx = (t[o + 6] as number) - ax;
  const acy = (t[o + 7] as number) - ay;
  const acz = (t[o + 8] as number) - az;
  const apx = p[0] - ax;
  const apy = p[1] - ay;
  const apz = p[2] - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  const at = (s: number, u: number): number => {
    const qx = ax + abx * s + acx * u - p[0];
    const qy = ay + aby * s + acy * u - p[1];
    const qz = az + abz * s + acz * u - p[2];
    return qx * qx + qy * qy + qz * qz;
  };
  if (d1 <= 0 && d2 <= 0) return at(0, 0);
  const bpx = apx - abx;
  const bpy = apy - aby;
  const bpz = apz - abz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return at(1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(d1 / (d1 - d3), 0);
  const cpx = apx - acx;
  const cpy = apy - acy;
  const cpz = apz - acz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return at(0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(0, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return at(1 - w, w);
  }
  const denom = 1 / (va + vb + vc);
  return at(vb * denom, vc * denom);
}

/** Scene-space points an edge must lie on to bound a face. */
function edgeSamples(edge: OverlayEdge): P3[] {
  const points: Vec3[] = [edge.start, edge.end, edge.signature.midpoint];
  const poly = edge.polyline;
  if (poly.length > 2) {
    for (const f of [0.25, 0.75]) {
      const at = poly[Math.round(f * (poly.length - 1))];
      if (at !== undefined) points.push(at);
    }
  }
  return points.map(occtToScene);
}

function inBox(p: P3, face: FaceTriangles, tol: number): boolean {
  return (
    p[0] >= face.min[0] - tol &&
    p[1] >= face.min[1] - tol &&
    p[2] >= face.min[2] - tol &&
    p[0] <= face.max[0] + tol &&
    p[1] <= face.max[1] + tol &&
    p[2] <= face.max[2] + tol
  );
}

function onFace(face: FaceTriangles, samples: readonly P3[]): boolean {
  const tolSq = FACE_EDGE_TOL_MM * FACE_EDGE_TOL_MM;
  for (const p of samples) {
    if (!inBox(p, face, FACE_EDGE_TOL_MM)) return false;
  }
  for (const p of samples) {
    let hit = false;
    for (let o = 0; o + 8 < face.tris.length; o += 9) {
      if (pointTriangleDistSq(p, face.tris, o) <= tolSq) {
        hit = true;
        break;
      }
    }
    if (!hit) return false;
  }
  return true;
}

/**
 * The overlay indices of every edge that bounds face `ordinal` of `geometry`,
 * in overlay order. Empty when the face is not in the mesh.
 *
 * A SEAM is left out: the line down a cylinder's side where its surface closes
 * on itself lies on that one face only, is not a boundary anyone means, and
 * cannot be filleted. Without this a hole wall's "loop" was its top circle,
 * its bottom circle and the seam joining them.
 */
export function faceEdgeIndices(
  geometry: BufferGeometry,
  ordinal: number,
  edges: readonly OverlayEdge[],
): number[] {
  const face = faceTriangles(geometry, ordinal);
  if (face === null) return [];
  const out: number[] = [];
  edges.forEach((edge, index) => {
    const samples = edgeSamples(edge);
    if (!onFace(face, samples)) return;
    if (onAnotherFace(geometry, ordinal, samples)) out.push(index);
  });
  return out;
}

function onAnotherFace(
  geometry: BufferGeometry,
  ordinal: number,
  samples: readonly P3[],
): boolean {
  const faces = faceCount(geometry);
  for (let other = 0; other < faces; other += 1) {
    if (other === ordinal) continue;
    const face = faceTriangles(geometry, other);
    if (face !== null && onFace(face, samples)) return true;
  }
  return false;
}

/** Every face ordinal edge `edge` bounds (two on a manifold solid). */
export function edgeFaceOrdinals(
  geometry: BufferGeometry,
  edge: OverlayEdge,
): number[] {
  const samples = edgeSamples(edge);
  const out: number[] = [];
  const faces = faceCount(geometry);
  for (let ordinal = 0; ordinal < faces; ordinal += 1) {
    const face = faceTriangles(geometry, ordinal);
    if (face !== null && onFace(face, samples)) out.push(ordinal);
  }
  return out;
}

function sameVertex(a: Vec3, b: Vec3): boolean {
  return (
    Math.abs(a.x - b.x) <= VERTEX_TOL_MM &&
    Math.abs(a.y - b.y) <= VERTEX_TOL_MM &&
    Math.abs(a.z - b.z) <= VERTEX_TOL_MM
  );
}

/**
 * The LOOP edge `seed` belongs to among `faceEdges` (one face's edges): the
 * edges connected to it end to end. A face's outer boundary and each hole in
 * it share no vertex, so each comes out as its own loop. Overlay order.
 */
export function edgeLoop(
  edges: readonly OverlayEdge[],
  faceEdges: readonly number[],
  seed: number,
): number[] {
  if (!faceEdges.includes(seed)) return [seed];
  const inLoop = new Set<number>([seed]);
  const queue = [seed];
  while (queue.length > 0) {
    const at = edges[queue.pop() as number];
    if (at === undefined) continue;
    for (const candidate of faceEdges) {
      if (inLoop.has(candidate)) continue;
      const other = edges[candidate];
      if (other === undefined) continue;
      if (
        sameVertex(at.start, other.start) ||
        sameVertex(at.start, other.end) ||
        sameVertex(at.end, other.start) ||
        sameVertex(at.end, other.end)
      ) {
        inLoop.add(candidate);
        queue.push(candidate);
      }
    }
  }
  return faceEdges.filter((index) => inLoop.has(index));
}

/**
 * The loop a double-click on edge `seed` selects (Fusion's gesture): the loop
 * on the face under the pointer when that face is one the edge bounds, else on
 * the first face it bounds. Just the edge when it bounds no face in the mesh.
 */
export function loopAtEdge(
  geometry: BufferGeometry,
  edges: readonly OverlayEdge[],
  seed: number,
  pointerFace: number | null,
): number[] {
  const edge = edges[seed];
  if (edge === undefined) return [];
  const faces = edgeFaceOrdinals(geometry, edge);
  const face =
    pointerFace !== null && faces.includes(pointerFace)
      ? pointerFace
      : faces[0];
  if (face === undefined) return [seed];
  return edgeLoop(edges, faceEdgeIndices(geometry, face, edges), seed);
}
