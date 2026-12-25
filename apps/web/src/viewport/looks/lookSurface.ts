/**
 * The vertex data a mesh is drawn from in the realistic style: per vertex where
 * it is in its own body, in mm (`lookPosition`, `lookNormal`), and its color and
 * how it takes light (`lookColor`, `lookParams`).
 *
 * All of a mesh's looks ride in these four attributes, so a frame of a hundred
 * members in five materials is still one draw call, with one material.
 */
import { surfaces } from "@loft/design/looks";
import type { SurfaceKey } from "@loft/design/looks";
import { BufferAttribute, BufferGeometry, Color, SRGBColorSpace } from "three";

import { faceLumps } from "../bodyPartition";
import { faceCount, faceStarts, setFaceMaterials } from "../glbGeometry";
import { type BodyFrame, bodyFrame, cutFrom } from "./bodyFrame";
import { lookOfFace, type MeshLooks } from "./faceLooks";
import { type DrawnLook, isClear, lookOf } from "./lookTypes";
import { loadLookTextures } from "./lookTextures";

/** The surfaces by number, as the shader's table lists them. */
export const SURFACE_KEYS = Object.keys(surfaces) as readonly SurfaceKey[];

/** Whether a surface is drawn from its place on the body at all. */
const placed = (look: DrawnLook) =>
  surfaces[lookOf(look).surface].kind !== "smooth";

const IDENTITY: BodyFrame = {
  length: [1, 0, 0],
  width: [0, 1, 0],
  thickness: [0, 0, 1],
  corner: [0, 0, 0],
};

/** The faces of each solid piece of each body, with the body's id. */
function pieces(
  geometry: BufferGeometry,
  looks: MeshLooks,
): { id: string; faces: number[] }[] {
  const lumps = faceLumps(geometry) ?? [
    Array.from({ length: faceCount(geometry) }, (_, face) => face),
  ];
  const out: { id: string; faces: number[] }[] = [];
  for (const lump of lumps) {
    // Bodies that touch are one lump of the mesh; the face's body splits them.
    const byBody = new Map<number, number[]>();
    for (const face of lump) {
      const body = looks.kind === "whole" ? 0 : (looks.faceBodies[face] ?? -1);
      const list = byBody.get(body);
      if (list === undefined) byBody.set(body, [face]);
      else list.push(face);
    }
    for (const [body, faces] of byBody) {
      const id =
        looks.kind === "whole" ? looks.body.id : (looks.bodies[body]?.id ?? "");
      out.push({ id, faces });
    }
  }
  return out;
}

const signedByte = (value: number) =>
  Math.round(Math.max(-1, Math.min(1, value)) * 127);
const byte = (value: number) =>
  Math.round(Math.max(0, Math.min(1, value)) * 255);

/** *geometry*'s attribute *name*, cleared to be written again. It is kept, not
 * replaced: the graphics card's copy of one taken off a mesh is never freed. */
function lookArray<T extends Float32Array | Int8Array | Uint8Array>(
  geometry: BufferGeometry,
  name: string,
  Kind: new (length: number) => T,
  count: number,
  size: number,
  normalized = size === 4,
): T {
  const held = geometry.getAttribute(name);
  if (
    held instanceof BufferAttribute &&
    held.array instanceof Kind &&
    held.array.length === count * size
  ) {
    held.array.fill(0);
    held.needsUpdate = true;
    return held.array;
  }
  const array = new Kind(count * size);
  geometry.setAttribute(name, new BufferAttribute(array, size, normalized));
  return array;
}

/** Write *looks* onto *geometry*, and ask for the textures they need. */
export function applyLooks(geometry: BufferGeometry, looks: MeshLooks): void {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const index = geometry.getIndex();
  const starts = faceStarts(geometry);
  const { count } = position;
  const where = lookArray(geometry, "lookPosition", Float32Array, count, 3);
  const facing = lookArray(geometry, "lookNormal", Int8Array, count, 4);
  const colors = lookArray(geometry, "lookColor", Uint8Array, count, 4);
  const params = lookArray(geometry, "lookParams", Uint8Array, count, 4, false);
  const color = new Color();
  const rgb = { r: 0, g: 0, b: 0 };
  const used = new Set<SurfaceKey>();

  for (const piece of pieces(geometry, looks)) {
    const drawn = piece.faces.map((face) => lookOfFace(looks, face));
    const frame = drawn.some(placed)
      ? bodyFrame(geometry, piece.faces)
      : IDENTITY;
    const [along, across] = cutFrom(piece.id);
    piece.faces.forEach((face, i) => {
      const own = drawn[i]!;
      const look = lookOf(own);
      used.add(look.surface);
      color.set(own.color).getRGB(rgb, SRGBColorSpace);
      const paint = [
        byte(rgb.r),
        byte(rgb.g),
        byte(rgb.b),
        byte(look.opacity ?? 1),
      ];
      const surface = [
        byte(look.metalness),
        byte(look.roughness),
        SURFACE_KEYS.indexOf(look.surface),
        0,
      ];
      const axes = own.turned
        ? [frame.width, frame.length, frame.thickness]
        : [frame.length, frame.width, frame.thickness];
      const corner = own.turned
        ? [frame.corner[1], frame.corner[0], frame.corner[2]]
        : frame.corner;
      const end = starts[face + 1] ?? 0;
      for (let k = starts[face] ?? 0; k < end; k += 1) {
        const v = index === null ? k : index.getX(k);
        const [x, y, z] = [
          position.getX(v),
          position.getY(v),
          position.getZ(v),
        ];
        const nx = normal === undefined ? 0 : normal.getX(v);
        const ny = normal === undefined ? 0 : normal.getY(v);
        const nz = normal === undefined ? 1 : normal.getZ(v);
        for (let axis = 0; axis < 3; axis += 1) {
          const a = axes[axis]!;
          where[v * 3 + axis] =
            a[0] * x +
            a[1] * y +
            a[2] * z -
            corner[axis]! +
            (axis === 0 ? along : axis === 1 ? across : 0);
          facing[v * 4 + axis] = signedByte(a[0] * nx + a[1] * ny + a[2] * nz);
        }
        colors.set(paint, v * 4);
        params.set(surface, v * 4);
      }
    });
  }
  void loadLookTextures(
    [...used].flatMap((key) => surfaces[key].texture ?? []),
  );
}

/** Per face, whether it is see-through; null when none is. */
export function clearFaces(
  geometry: BufferGeometry,
  looks: MeshLooks,
): ReadonlySet<number> | null {
  const out = new Set<number>();
  const count = faceCount(geometry);
  for (let face = 0; face < count; face += 1) {
    if (isClear(lookOfFace(looks, face))) out.add(face);
  }
  return out.size === 0 ? null : out;
}

export interface LookSurface {
  geometry: BufferGeometry;
  clear: "none" | "some" | "all";
}

const made = new WeakMap<
  BufferGeometry,
  { looks: MeshLooks; surface: LookSurface }[]
>();

/**
 * *surface* with *looks*, for the instances of a part: one per part however
 * often it is used, sharing every buffer but the looks' own, gone when
 * *surface* is. Its see-through faces are draw group 1.
 */
export function lookSurface(
  surface: BufferGeometry,
  looks: MeshLooks,
): LookSurface {
  let list = made.get(surface);
  if (list === undefined) {
    const own: { looks: MeshLooks; surface: LookSurface }[] = [];
    list = own;
    made.set(surface, own);
    const drop = () => {
      surface.removeEventListener("dispose", drop);
      made.delete(surface);
      for (const one of own) one.surface.geometry.dispose();
    };
    surface.addEventListener("dispose", drop);
  }
  const held = list.find((one) => one.looks === looks);
  if (held !== undefined) return held.surface;
  const geometry = new BufferGeometry();
  geometry.setIndex(surface.index);
  for (const [name, attribute] of Object.entries(surface.attributes)) {
    if (name !== "color") geometry.setAttribute(name, attribute);
  }
  geometry.boundingBox = surface.boundingBox;
  geometry.boundingSphere = surface.boundingSphere;
  geometry.userData = {
    ...surface.userData,
    loftFaceStarts: faceStarts(surface),
  };
  applyLooks(geometry, looks);
  const clear = clearFaces(surface, looks);
  setFaceMaterials(geometry, (face) => (clear?.has(face) === true ? 1 : 0));
  const out: LookSurface = {
    geometry,
    clear:
      clear === null
        ? "none"
        : clear.size === faceCount(surface)
          ? "all"
          : "some",
  };
  list.push({ looks, surface: out });
  return out;
}
