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
 * An edge BOUNDS a face when it lies along the face's TRIANGULATION BOUNDARY
 * (the triangle sides used once within the face, after welding; see
 * `faceBoundaryEdges`), not merely anywhere on its triangles. That matters:
 *
 *  - a second body standing on a face has its bottom edges INSIDE that face's
 *    triangles, and they are not the face's edges;
 *  - a seam (where a cylinder closes on itself) is a welded interior side, so
 *    it is not on the boundary and drops out without a special case.
 *
 * The test is tight where the mesh is exact and loose only where it cannot be.
 * An edge's END VERTICES are triangulation nodes, and a STRAIGHT edge lies on
 * the boundary exactly, so those are held to float32 noise
 * ({@link EXACT_TOL_MM}) — which is what keeps the far edge of a 0.1 mm
 * chamfer next to the face out. Only the interior samples of a CURVED edge get
 * the mesh's chord sag ({@link FACE_EDGE_TOL_MM}), since the boundary there is
 * a polygon inscribed in the curve.
 *
 * Candidates are also limited to edges of the BODY that owns the face (by its
 * end vertex, as `hiddenPicks.ts` assigns edges to bodies).
 *
 * The pick still stores the edges' stable signatures; nothing here is
 * persisted. Pure and node-testable (the `unit` vitest project).
 */
import type { BufferGeometry } from "three";

import type { OverlayEdge, Vec3 } from "../api/measure";
import { MESH_LINEAR_DEFLECTION_MM } from "../api/client";
import { occtToScene } from "../measure/geometry";
import { faceLumps, WELD_MM, weldKey } from "./bodyPartition";
import { faceBoundaryEdges, faceCount, faceStarts } from "./glbGeometry";

/** Chord sag of the mesh plus margin: curved-edge interior samples only. */
export const FACE_EDGE_TOL_MM = MESH_LINEAR_DEFLECTION_MM * 1.5;

/** Float32 noise on an exact mesh node or a straight boundary. */
export const EXACT_TOL_MM = 2e-3;

/** Two edge endpoints closer than this are one B-rep vertex. */
const VERTEX_TOL_MM = 1e-3;

type P3 = readonly [number, number, number];

/** One face's boundary segments (6 floats each) and their bounding box. */
interface FaceBoundary {
  segs: Float32Array;
  min: [number, number, number];
  max: [number, number, number];
}

interface MeshCache {
  boundaries: Map<number, FaceBoundary | null>;
  /** Face ordinal → its lump's vertex weld keys (null: no partition). */
  lumpOfFace: Map<number, number> | null;
  lumpKeys: Map<number, Set<string>>;
  /** Per overlay-edge list: face ordinal → its edge indices. */
  faceEdges: WeakMap<readonly OverlayEdge[], Map<number, number[]>>;
}

/** Per mesh, built lazily (a mesh is replaced, never mutated). */
const caches = new WeakMap<BufferGeometry, MeshCache>();

function cacheOf(geometry: BufferGeometry): MeshCache {
  let cache = caches.get(geometry);
  if (cache === undefined) {
    const lumps = faceLumps(geometry);
    let lumpOfFace: Map<number, number> | null = null;
    if (lumps !== null && lumps.length > 1) {
      lumpOfFace = new Map();
      lumps.forEach((faces, lump) => {
        for (const face of faces) lumpOfFace?.set(face, lump);
      });
    }
    cache = {
      boundaries: new Map(),
      lumpOfFace,
      lumpKeys: new Map(),
      faceEdges: new WeakMap(),
    };
    caches.set(geometry, cache);
  }
  return cache;
}

function boundaryOf(
  geometry: BufferGeometry,
  ordinal: number,
): FaceBoundary | null {
  const cache = cacheOf(geometry);
  if (cache.boundaries.has(ordinal)) {
    return cache.boundaries.get(ordinal) ?? null;
  }
  let boundary: FaceBoundary | null = null;
  if (ordinal >= 0 && ordinal < faceCount(geometry)) {
    const lines = faceBoundaryEdges(geometry, new Set([ordinal]));
    const position = lines?.getAttribute("position");
    if (position !== undefined) {
      const segs = Float32Array.from(position.array as ArrayLike<number>);
      const min: [number, number, number] = [Infinity, Infinity, Infinity];
      const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < segs.length; i += 3) {
        for (let k = 0; k < 3; k += 1) {
          const v = segs[i + k] as number;
          if (v < min[k]!) min[k] = v;
          if (v > max[k]!) max[k] = v;
        }
      }
      boundary = { segs, min, max };
    }
    lines?.dispose();
  }
  cache.boundaries.set(ordinal, boundary);
  return boundary;
}

/** The vertex weld keys of the lump (body) owning `ordinal`, or null. */
function lumpKeysOf(
  geometry: BufferGeometry,
  ordinal: number,
): Set<string> | null {
  const cache = cacheOf(geometry);
  const lump = cache.lumpOfFace?.get(ordinal);
  if (cache.lumpOfFace === null || lump === undefined) return null;
  const known = cache.lumpKeys.get(lump);
  if (known !== undefined) return known;
  const keys = new Set<string>();
  const index = geometry.getIndex();
  const position = geometry.getAttribute("position");
  const starts = faceStarts(geometry);
  if (index !== null && position !== undefined) {
    for (const [face, owner] of cache.lumpOfFace) {
      if (owner !== lump) continue;
      const end = starts[face + 1] as number;
      for (let i = starts[face] as number; i < end; i += 1) {
        const v = index.array[i] as number;
        keys.add(weldKey(position.getX(v), position.getY(v), position.getZ(v)));
      }
    }
  }
  cache.lumpKeys.set(lump, keys);
  return keys;
}

/** Is scene point `p` a vertex of the lump (one weld step either way)? */
function inLump(keys: Set<string>, p: P3): boolean {
  for (const dx of [-WELD_MM, 0, WELD_MM]) {
    for (const dy of [-WELD_MM, 0, WELD_MM]) {
      for (const dz of [-WELD_MM, 0, WELD_MM]) {
        if (keys.has(weldKey(p[0] + dx, p[1] + dy, p[2] + dz))) return true;
      }
    }
  }
  return false;
}

/** Squared distance from `p` to segment `o` of `segs`. */
function pointSegmentDistSq(p: P3, segs: Float32Array, o: number): number {
  const ax = segs[o] as number;
  const ay = segs[o + 1] as number;
  const az = segs[o + 2] as number;
  const dx = (segs[o + 3] as number) - ax;
  const dy = (segs[o + 4] as number) - ay;
  const dz = (segs[o + 5] as number) - az;
  const len = dx * dx + dy * dy + dz * dz;
  let t =
    len === 0
      ? 0
      : ((p[0] - ax) * dx + (p[1] - ay) * dy + (p[2] - az) * dz) / len;
  t = Math.max(0, Math.min(1, t));
  const qx = ax + dx * t - p[0];
  const qy = ay + dy * t - p[1];
  const qz = az + dz * t - p[2];
  return qx * qx + qy * qy + qz * qz;
}

function nearBoundary(face: FaceBoundary, p: P3, tol: number): boolean {
  if (
    p[0] < face.min[0] - tol ||
    p[1] < face.min[1] - tol ||
    p[2] < face.min[2] - tol ||
    p[0] > face.max[0] + tol ||
    p[1] > face.max[1] + tol ||
    p[2] > face.max[2] + tol
  ) {
    return false;
  }
  const tolSq = tol * tol;
  for (let o = 0; o + 5 < face.segs.length; o += 6) {
    if (pointSegmentDistSq(p, face.segs, o) <= tolSq) return true;
  }
  return false;
}

interface Samples {
  /** The two end vertices: exact mesh nodes. */
  ends: P3[];
  /** Interior points: on the boundary exactly for a line, within sag else. */
  interior: P3[];
  straight: boolean;
}

function edgeSamples(edge: OverlayEdge): Samples {
  const interior: Vec3[] = [edge.signature.midpoint];
  const poly = edge.polyline;
  if (poly.length > 2) {
    for (const f of [0.25, 0.75]) {
      const at = poly[Math.round(f * (poly.length - 1))];
      if (at !== undefined) interior.push(at);
    }
  }
  return {
    ends: [edge.start, edge.end].map(occtToScene),
    interior: interior.map(occtToScene),
    straight: edge.signature.curve === "line",
  };
}

function onBoundary(face: FaceBoundary, s: Samples): boolean {
  for (const p of s.ends) {
    if (!nearBoundary(face, p, EXACT_TOL_MM)) return false;
  }
  const tol = s.straight ? EXACT_TOL_MM : FACE_EDGE_TOL_MM;
  for (const p of s.interior) {
    if (!nearBoundary(face, p, tol)) return false;
  }
  return true;
}

/**
 * The overlay indices of every edge that bounds face `ordinal` of `geometry`,
 * in overlay order. Empty when the face is not in the mesh. Memoised per
 * (mesh, edge list, face), since hover asks on every face change.
 */
export function faceEdgeIndices(
  geometry: BufferGeometry,
  ordinal: number,
  edges: readonly OverlayEdge[],
): number[] {
  const cache = cacheOf(geometry);
  let byFace = cache.faceEdges.get(edges);
  if (byFace === undefined) {
    byFace = new Map();
    cache.faceEdges.set(edges, byFace);
  }
  const known = byFace.get(ordinal);
  if (known !== undefined) return known;
  const out: number[] = [];
  const face = boundaryOf(geometry, ordinal);
  if (face !== null) {
    const lump = lumpKeysOf(geometry, ordinal);
    edges.forEach((edge, index) => {
      const samples = edgeSamples(edge);
      if (lump !== null && !samples.ends.every((p) => inLump(lump, p))) return;
      if (onBoundary(face, samples)) out.push(index);
    });
  }
  byFace.set(ordinal, out);
  return out;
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
    const face = boundaryOf(geometry, ordinal);
    if (face === null || !onBoundary(face, samples)) continue;
    const lump = lumpKeysOf(geometry, ordinal);
    if (lump !== null && !samples.ends.every((p) => inLump(lump, p))) continue;
    out.push(ordinal);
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

/**
 * A face's OUTER loop — what a double-click on the face takes: of its loops,
 * the longest (a hole's rim is always shorter than the boundary around it).
 */
export function outerLoop(
  geometry: BufferGeometry,
  edges: readonly OverlayEdge[],
  ordinal: number,
): number[] {
  const own = faceEdgeIndices(geometry, ordinal, edges);
  const seen = new Set<number>();
  let best: number[] = [];
  let bestLength = -1;
  for (const seed of own) {
    if (seen.has(seed)) continue;
    const loop = edgeLoop(edges, own, seed);
    for (const i of loop) seen.add(i);
    const length = loop.reduce(
      (sum, i) => sum + (edges[i]?.signature.length_mm ?? 0),
      0,
    );
    if (length > bestLength) {
      best = loop;
      bestLength = length;
    }
  }
  return best;
}
