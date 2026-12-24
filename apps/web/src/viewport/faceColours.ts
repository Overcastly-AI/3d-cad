/**
 * Face tints as vertex colours (APPEARANCE): one attribute on the mesh, which
 * the matcap material multiplies, so a coloured part costs no extra draw call.
 */
import { BufferGeometry, Color, Float32BufferAttribute } from "three";

import { faceStarts } from "./glbGeometry";

/** The vertex colours that draw each face of *geometry* in its tint; a face
 * with none stays white, which the material shows as its own colour. */
export function faceColourAttribute(
  geometry: BufferGeometry,
  tints: ReadonlyMap<number, string>,
): Float32BufferAttribute {
  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3).fill(1);
  const starts = faceStarts(geometry);
  const index = geometry.index;
  const color = new Color();
  for (const [face, tint] of tints) {
    const from = starts[face];
    const to = starts[face + 1];
    if (from === undefined || to === undefined) continue;
    color.set(tint);
    for (let k = from; k < to; k += 1) {
      const vertex = index === null ? k : index.getX(k);
      colors[vertex * 3] = color.r;
      colors[vertex * 3 + 1] = color.g;
      colors[vertex * 3 + 2] = color.b;
    }
  }
  return new Float32BufferAttribute(colors, 3);
}

const coloured = new WeakMap<
  BufferGeometry,
  { tints: ReadonlyMap<number, string>; geometry: BufferGeometry }[]
>();

/**
 * *surface* with its faces tinted, for the instances of a part: one geometry
 * per part however often it is used. It shares every buffer of *surface* but
 * the colours (two parts can share one mesh and not their colours) and goes
 * when *surface* does.
 */
export function colouredSurface(
  surface: BufferGeometry,
  tints: ReadonlyMap<number, string>,
): BufferGeometry {
  let made = coloured.get(surface);
  if (made === undefined) {
    const list: {
      tints: ReadonlyMap<number, string>;
      geometry: BufferGeometry;
    }[] = [];
    made = list;
    coloured.set(surface, list);
    const drop = () => {
      surface.removeEventListener("dispose", drop);
      coloured.delete(surface);
      for (const one of list) one.geometry.dispose();
    };
    surface.addEventListener("dispose", drop);
  }
  const held = made.find((one) => one.tints === tints);
  if (held !== undefined) return held.geometry;
  const geometry = new BufferGeometry();
  geometry.setIndex(surface.index);
  for (const [name, attribute] of Object.entries(surface.attributes)) {
    geometry.setAttribute(name, attribute);
  }
  for (const group of surface.groups) {
    geometry.addGroup(group.start, group.count, group.materialIndex);
  }
  geometry.boundingBox = surface.boundingBox;
  geometry.boundingSphere = surface.boundingSphere;
  geometry.userData = { ...surface.userData };
  geometry.setAttribute("color", faceColourAttribute(surface, tints));
  made.push({ tints, geometry });
  return geometry;
}
