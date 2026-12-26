/**
 * What a picture would be of, as a short text: two are the same when the bodies
 * drawn, where they stand, their looks and the section are. The camera and what
 * is highlighted are not in it.
 */
import type { BufferAttribute, BufferGeometry, Object3D } from "three";

import { piecesOf } from "./tracedScene";

const hashes = new WeakMap<
  object,
  { version: number; array: unknown; hash: number }
>();

const mix = (hash: number, value: number) =>
  Math.imul(hash ^ value, 0x01000193) >>> 0;

/** The contents of *attribute*, read again only when it was written to. */
function hashOf(attribute: BufferAttribute | null | undefined): number {
  if (attribute == null) return 0;
  const { array, version } = attribute;
  const held = hashes.get(attribute);
  if (held?.version === version && held.array === array) return held.hash;
  let hash = 0x811c9dc5;
  const { buffer, byteOffset, byteLength } = array;
  const words = byteOffset % 4 === 0 ? Math.floor(byteLength / 4) : 0;
  const whole = new Uint32Array(buffer, words === 0 ? 0 : byteOffset, words);
  for (let i = 0; i < words; i += 1) hash = mix(hash, whole[i]!);
  const rest = new Uint8Array(buffer, byteOffset + words * 4);
  for (let i = 0; i < byteLength - words * 4; i += 1) {
    hash = mix(hash, rest[i]!);
  }
  hashes.set(attribute, { version, array, hash });
  return hash;
}

const shapeOf = (geometry: BufferGeometry) =>
  [
    geometry.getIndex(),
    ...["position", "lookPosition", "lookColor", "lookParams"].map(
      (name) => geometry.getAttribute(name) as BufferAttribute,
    ),
  ].map(hashOf);

export function viewMark(scene: Object3D): string {
  scene.updateMatrixWorld();
  const drawn = piecesOf(scene).map(
    ({ geometry, mesh, material, start, count }) => ({
      geometry,
      start,
      end: start + count,
      at: mesh.matrixWorld.elements.map((value) => value.toFixed(5)).join(),
      how: [
        material.opacity,
        ...(material.clippingPlanes?.[0]?.normal.toArray() ?? []),
        material.clippingPlanes?.[0]?.constant,
      ].join(),
      mesh,
    }),
  );
  const runs: typeof drawn = [];
  // A highlight splits a body's triangles into runs; they are one run here.
  for (const next of drawn.sort((a, b) =>
    a.mesh === b.mesh ? a.start - b.start : a.mesh.id - b.mesh.id,
  )) {
    const last = runs.at(-1);
    if (
      last?.mesh === next.mesh &&
      last.end === next.start &&
      last.how === next.how
    ) {
      last.end = next.end;
    } else runs.push(next);
  }
  return runs
    .map((run) =>
      [...shapeOf(run.geometry), run.at, run.how, run.start, run.end].join(),
    )
    .sort()
    .join("|");
}
