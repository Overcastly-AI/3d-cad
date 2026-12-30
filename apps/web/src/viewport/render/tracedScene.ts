/**
 * The model on screen as the path tracer takes it: one mesh in world space, with
 * each point's look beside it. Only what is drawn as a body goes in: sketches,
 * marks, edges and the grid are drawn with other materials, and a hidden body's
 * faces with one that is not visible. Highlights belong to the viewport's
 * material, so a selected body is its own color here.
 */
import {
  Box3,
  type BufferGeometry,
  type Material,
  Matrix3,
  type Mesh,
  type Object3D,
  Plane,
  Vector3,
  type Vector4,
} from "three";

import { CAP_NAME, hatchLines } from "../capHatch";
import { LookMaterial } from "../looks/lookMaterial";

/** What light does at a surface; the tracer has one material for each. */
export const SOLID = 0;
export const GLASS = 1;
export const GHOST = 2;

/** More than this does not fit the memory of a common graphics card. */
export const MAX_TRIANGLES = 3_000_000;

export class PictureError extends Error {}

export interface TracedScene {
  position: Float32Array;
  /** The normal, and how metallic it is. */
  normal: Float32Array;
  /** The normal in its own body, and how rough it is. */
  bodyNormal: Float32Array;
  /** The place in its own body in mm, and the number of its surface. */
  bodyPlace: Float32Array;
  /** Linear color. */
  color: Float32Array;
  /** `SOLID`, `GLASS` or `GHOST`, per point. */
  kind: Uint32Array;
  index: Uint32Array;
  /** How much of a see-through body is there. */
  ghost: number;
  /** The section: what is on its positive side is kept. */
  clip: Plane | null;
  /** Where the cut face's hatch lines run (`hatchLines`). */
  hatch: Vector4 | null;
  /** The box around what is kept. */
  box: Box3;
}

interface Piece {
  geometry: BufferGeometry;
  mesh: Mesh;
  material: LookMaterial;
  start: number;
  count: number;
}

function shown(object: Object3D): boolean {
  for (let at: Object3D | null = object; at !== null; at = at.parent) {
    if (!at.visible) return false;
  }
  return true;
}

/** The runs of triangles of *scene* that are drawn as bodies. */
export function piecesOf(scene: Object3D): Piece[] {
  const out: Piece[] = [];
  scene.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh || !shown(mesh)) return;
    const { geometry } = mesh;
    const total =
      geometry.getIndex()?.count ??
      geometry.getAttribute("position")?.count ??
      0;
    const add = (material: Material | undefined, from: number, n: number) => {
      const count = Math.min(from + n, total) - from;
      if (
        material instanceof LookMaterial &&
        material.visible &&
        count > 0 &&
        geometry.getAttribute("lookColor") !== undefined
      ) {
        out.push({ geometry, mesh, material, start: from, count });
      }
    };
    if (Array.isArray(mesh.material)) {
      const materials = mesh.material;
      for (const group of geometry.groups) {
        add(materials[group.materialIndex ?? 0], group.start, group.count);
      }
    } else {
      add(mesh.material, 0, total);
    }
  });
  return out;
}

const linear = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

/** Let the page go on after this long at work. */
const SLICE_MS = 10;

/** The bodies *scene* shows, or null once *signal* says to stop. */
export async function traceScene(
  scene: Object3D,
  signal?: AbortSignal,
): Promise<TracedScene | null> {
  scene.updateMatrixWorld();
  const pieces = piecesOf(scene);
  const corners = pieces.reduce((sum, piece) => sum + piece.count, 0);
  if (corners === 0) {
    throw new PictureError(
      "There is nothing to make a picture of. Show a body first.",
    );
  }
  if (corners / 3 > MAX_TRIANGLES) {
    throw new PictureError(
      "The model on screen is too detailed for a picture. Hide some of its parts and try again.",
    );
  }

  let slice = performance.now();
  /** Whether to stop; lets the page have a turn when one is due. */
  const stopped = async () => {
    if (performance.now() - slice > SLICE_MS) {
      await new Promise((next) => setTimeout(next, 0));
      slice = performance.now();
    }
    return signal?.aborted === true;
  };

  const index = new Uint32Array(corners);
  // As many points as corners at most; cut to size at the end.
  const pieceOf = new Uint32Array(corners);
  const vertexOf = new Uint32Array(corners);
  let points = 0;
  let at = 0;
  for (const [p, { geometry, start, count }] of pieces.entries()) {
    const order = geometry.getIndex();
    const seen = new Map<number, number>();
    for (let k = start; k < start + count; k += 1) {
      const vertex = order === null ? k : order.getX(k);
      let point = seen.get(vertex);
      if (point === undefined) {
        point = points;
        points += 1;
        seen.set(vertex, point);
        pieceOf[point] = p;
        vertexOf[point] = vertex;
      }
      index[at] = point;
      at += 1;
      if (k % 4096 === 0 && (await stopped())) return null;
    }
  }

  const out: TracedScene = {
    position: new Float32Array(points * 3),
    normal: new Float32Array(points * 4),
    bodyNormal: new Float32Array(points * 4),
    bodyPlace: new Float32Array(points * 4),
    color: new Float32Array(points * 4),
    kind: new Uint32Array(points),
    index,
    ghost: 1,
    clip: null,
    hatch: null,
    box: new Box3(),
  };
  const place = new Vector3();
  const facing = new Vector3();
  const turn = new Matrix3();
  let last = -1;
  for (let i = 0; i < points; i += 1) {
    const p = pieceOf[i]!;
    const { geometry, mesh, material } = pieces[p]!;
    if (p !== last) {
      last = p;
      turn.getNormalMatrix(mesh.matrixWorld);
      if (material.opacity < 1) out.ghost = material.opacity;
      out.clip ??= material.clippingPlanes?.[0]?.clone() ?? null;
    }
    const v = vertexOf[i]!;
    const lookPosition = geometry.getAttribute("lookPosition");
    const lookNormal = geometry.getAttribute("lookNormal");
    const lookColor = geometry.getAttribute("lookColor");
    const lookParams = geometry.getAttribute("lookParams");
    place
      .fromBufferAttribute(geometry.getAttribute("position"), v)
      .applyMatrix4(mesh.matrixWorld);
    place.toArray(out.position, i * 3);
    if (out.clip === null || out.clip.distanceToPoint(place) >= 0) {
      out.box.expandByPoint(place);
    }
    facing
      .fromBufferAttribute(geometry.getAttribute("normal"), v)
      .applyMatrix3(turn)
      .normalize();
    out.normal.set(
      [facing.x, facing.y, facing.z, lookParams.getX(v) / 255],
      i * 4,
    );
    out.bodyNormal.set(
      [
        lookNormal.getX(v),
        lookNormal.getY(v),
        lookNormal.getZ(v),
        lookParams.getY(v) / 255,
      ],
      i * 4,
    );
    out.bodyPlace.set(
      [
        lookPosition.getX(v),
        lookPosition.getY(v),
        lookPosition.getZ(v),
        lookParams.getZ(v),
      ],
      i * 4,
    );
    const there = lookColor.getW(v);
    const ghost = material.opacity < 1;
    const kind = ghost ? GHOST : there < 0.999 ? GLASS : SOLID;
    out.kind[i] = kind;
    // Light through glass takes on as much of its color as the glass is there.
    const tint = kind === GLASS ? there : 1;
    const paint = (value: number) => 1 + (linear(value) - 1) * tint;
    out.color.set(
      [
        paint(lookColor.getX(v)),
        paint(lookColor.getY(v)),
        paint(lookColor.getZ(v)),
        1,
      ],
      i * 4,
    );
    if (i % 2048 === 0 && (await stopped())) return null;
  }
  if (out.clip !== null) {
    cutBox(out, out.clip);
    const cap = scene.getObjectByName(CAP_NAME) as Mesh | undefined;
    if (cap !== undefined) out.hatch = hatchLines(cap);
  }
  if (out.box.isEmpty()) {
    throw new PictureError(
      "The section cuts away everything on screen. Move it and try again.",
    );
  }
  return out;
}

/** Take in the points where the section crosses an edge: a cut box has none of
 * its own there. */
function cutBox({ index, position, box }: TracedScene, clip: Plane): void {
  const [a, b] = [new Vector3(), new Vector3()];
  for (let i = 0; i < index.length; i += 3) {
    for (let side = 0; side < 3; side += 1) {
      a.fromArray(position, index[i + side]! * 3);
      b.fromArray(position, index[i + ((side + 1) % 3)]! * 3);
      const [da, db] = [clip.distanceToPoint(a), clip.distanceToPoint(b)];
      if (da < 0 !== db < 0) box.expandByPoint(a.lerp(b, da / (da - db)));
    }
  }
}
