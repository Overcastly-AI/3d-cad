/**
 * The studio the realistic style is lit by: the look library's `studio`, a
 * neutral room with soft boxes, painted into a small panorama and filtered by
 * three for rough and smooth surfaces alike. Nothing is downloaded.
 */
import { studio } from "@loft/design/looks";
import {
  type Camera,
  DataTexture,
  DataUtils,
  EquirectangularReflectionMapping,
  type Euler,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  PMREMGenerator,
  RGBAFormat,
  type Texture,
  Vector3,
  type WebGLRenderer,
} from "three";

const WIDTH = 256;
const HEIGHT = 128;
const RAD = Math.PI / 180;

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** The light arriving from *azimuth*, *elevation* (degrees). */
export function studioLight(azimuth: number, elevation: number): number {
  const s = Math.sin(elevation * RAD);
  const { floor, horizon, ceiling } = studio;
  let level =
    s < 0
      ? horizon + (floor - horizon) * smooth(0, 0.5, -s)
      : horizon + (ceiling - horizon) * smooth(0, 1, s);
  for (const box of studio.boxes) {
    let turn = azimuth - box.azimuth;
    turn -= 360 * Math.round(turn / 360);
    // A box is as wide overhead as at the horizon, in degrees of view.
    const x = Math.abs(turn) * Math.cos(elevation * RAD);
    const y = Math.abs(elevation - box.elevation);
    const inside =
      (1 - smooth(box.width / 2 - 5, box.width / 2 + 5, x)) *
      (1 - smooth(box.height / 2 - 5, box.height / 2 + 5, y));
    level += box.level * inside;
  }
  return level;
}

const facing = new Vector3();

/** Turn the studio to stand behind whoever looks through *camera*. */
export function turnStudio(turn: Euler, camera: Camera): void {
  camera.getWorldDirection(facing);
  // Looking straight down, the way up is the way the viewer faces.
  if (Math.hypot(facing.x, facing.z) < 1e-3) {
    facing.setFromMatrixColumn(camera.matrixWorld, 1);
  }
  // The panorama's middle is +X; the quarter turn puts it behind the viewer.
  turn.set(0, Math.atan2(-facing.x, -facing.z) - Math.PI / 2, 0);
}

/** The studio as a picture of everything around the model. */
export function panorama(): DataTexture {
  const data = new Uint16Array(WIDTH * HEIGHT * 4);
  const one = DataUtils.toHalfFloat(1);
  for (let y = 0; y < HEIGHT; y += 1) {
    const elevation = ((y + 0.5) / HEIGHT) * 180 - 90;
    for (let x = 0; x < WIDTH; x += 1) {
      const level = DataUtils.toHalfFloat(
        // Mirrored: seen from inside, the panorama runs right to left.
        studioLight(180 - ((x + 0.5) / WIDTH) * 360, elevation),
      );
      const at = (y * WIDTH + x) * 4;
      data[at] = level;
      data[at + 1] = level;
      data[at + 2] = level;
      data[at + 3] = one;
    }
  }
  const texture = new DataTexture(
    data,
    WIDTH,
    HEIGHT,
    RGBAFormat,
    HalfFloatType,
  );
  texture.mapping = EquirectangularReflectionMapping;
  texture.colorSpace = LinearSRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const rooms = new WeakMap<WebGLRenderer, Texture>();

/** The studio as *renderer* samples it: made once for each canvas. */
export function studioEnvironment(renderer: WebGLRenderer): Texture {
  const held = rooms.get(renderer);
  if (held !== undefined) return held;
  const generator = new PMREMGenerator(renderer);
  const source = panorama();
  const texture = generator.fromEquirectangular(source).texture;
  source.dispose();
  generator.dispose();
  rooms.set(renderer, texture);
  // The driver took the canvas back: what it held is gone, so make it again.
  renderer.domElement.addEventListener(
    "webglcontextrestored",
    () => rooms.delete(renderer),
    { once: true },
  );
  return texture;
}
