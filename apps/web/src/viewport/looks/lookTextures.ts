/**
 * The photo textures, in one texture array every look shares. A texture is
 * fetched the first time a look on screen needs it, from the app's own bundle;
 * until it is here (or if it cannot be read) that look is its plain color.
 */
import type { LookTexture } from "@loft/design/looks";
import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
} from "three";
import { create } from "zustand";

import concrete from "./textures/concrete.webp";
import oak from "./textures/oak.webp";
import osb from "./textures/osb.webp";
import plywood from "./textures/plywood.webp";
import softwood from "./textures/softwood.webp";

const URLS: Readonly<Record<LookTexture, string>> = {
  concrete,
  oak,
  osb,
  plywood,
  softwood,
};
const SIZE = 1024;

function arrayOf(size: number, layers: readonly Uint8ClampedArray[]) {
  const bytes = size * size * 4;
  const data = new Uint8Array(bytes * Math.max(layers.length, 1)).fill(188);
  layers.forEach((layer, i) => data.set(layer, bytes * i));
  const texture = new DataArrayTexture(
    data,
    size,
    size,
    Math.max(layers.length, 1),
  );
  texture.format = RGBAFormat;
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** What the shader reads. Shared by every look material, so a texture that
 * arrives reaches them all. */
export const lookTextureUniform: { value: DataArrayTexture } = {
  value: arrayOf(1, []),
};

interface LookTextureState {
  /** The textures here, in the order of their layers. */
  layers: readonly LookTexture[];
}
/** Changes when a texture arrives, so a canvas knows to draw again. */
export const useLookTextures = create<LookTextureState>(() => ({ layers: [] }));

const pixels: Uint8ClampedArray[] = [];
const asked = new Set<LookTexture>();
/** Every load asked for so far. */
let latest: Promise<void> = Promise.resolve();

async function read(url: string): Promise<Uint8ClampedArray> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) throw new Error("no 2D canvas");
  context.drawImage(image, 0, 0, SIZE, SIZE);
  return context.getImageData(0, 0, SIZE, SIZE).data;
}

/** Load what is not here yet; settles when these are, or have failed. */
export function loadLookTextures(names: readonly LookTexture[]): Promise<void> {
  const wanted = [...new Set(names)].filter((name) => !asked.has(name));
  if (wanted.length === 0) return latest;
  for (const name of wanted) asked.add(name);
  const loading = (async () => {
    const got: { name: LookTexture; data: Uint8ClampedArray }[] = [];
    await Promise.all(
      wanted.map(async (name) => {
        try {
          got.push({ name, data: await read(URLS[name]) });
        } catch {
          // Its looks stay their plain color; a later part may ask again.
          asked.delete(name);
        }
      }),
    );
    if (got.length === 0) return;
    // Pixels and names in one step: two loads can finish in any order.
    pixels.push(...got.map((one) => one.data));
    lookTextureUniform.value.dispose();
    lookTextureUniform.value = arrayOf(SIZE, pixels);
    useLookTextures.setState(({ layers }) => ({
      layers: [...layers, ...got.map((one) => one.name)],
    }));
  })();
  latest = Promise.all([latest, loading]).then(() => undefined);
  return latest;
}
