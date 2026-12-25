/** What a picture can be: its size, its quality, what is behind the model, and
 * the camera it is taken with. */
import {
  type Camera,
  MathUtils,
  OrthographicCamera,
  PerspectiveCamera,
} from "three";

export type PictureSize = "screen" | "hd" | "uhd";
export type PictureQuality = "draft" | "good" | "best";
export type PictureBackground = "studio" | "white" | "transparent";

export interface Pixels {
  width: number;
  height: number;
}

const FIXED = {
  hd: { width: 1920, height: 1080 },
  uhd: { width: 3840, height: 2160 },
} as const;

/** The pixels of *size*; *screen* is the viewport's own, in device pixels. */
export const pixelsOf = (size: PictureSize, screen: Pixels): Pixels =>
  size === "screen" ? screen : FIXED[size];

/** How many times each pixel is worked out: the noise halves for four times
 * as many. */
export const SAMPLES: Readonly<Record<PictureQuality, number>> = {
  draft: 32,
  good: 250,
  best: 1200,
};

/** *view* as a camera for a picture of *pixels*: all that is on screen is in
 * the picture, and a picture of another shape shows more at its sides. */
export function pictureCamera(
  view: Camera,
  pixels: Pixels,
): PerspectiveCamera | OrthographicCamera {
  view.updateWorldMatrix(true, false);
  const aspect = pixels.width / pixels.height;
  if (view instanceof PerspectiveCamera) {
    const camera = view.clone();
    if (aspect < view.aspect) {
      const half = Math.tan(MathUtils.degToRad(view.fov) / 2);
      camera.fov = MathUtils.radToDeg(
        2 * Math.atan((half * view.aspect) / aspect),
      );
    }
    camera.aspect = aspect;
    return placed(camera, view);
  }
  if (view instanceof OrthographicCamera) {
    const camera = view.clone();
    const [width, height] = [view.right - view.left, view.top - view.bottom];
    const middle = [(view.left + view.right) / 2, (view.top + view.bottom) / 2];
    const wide = Math.max(width, height * aspect);
    camera.left = middle[0]! - wide / 2;
    camera.right = middle[0]! + wide / 2;
    camera.top = middle[1]! + wide / aspect / 2;
    camera.bottom = middle[1]! - wide / aspect / 2;
    return placed(camera, view);
  }
  throw new Error("a picture needs a perspective or parallel view");
}

function placed<T extends PerspectiveCamera | OrthographicCamera>(
  camera: T,
  view: Camera,
): T {
  camera.clearViewOffset();
  camera.matrixWorld.copy(view.matrixWorld);
  camera.matrixWorldInverse.copy(view.matrixWorld).invert();
  camera.updateProjectionMatrix();
  return camera;
}

/** How much of the model one pixel covers, in mm, *distance* mm away. */
export function pixelSize(
  camera: PerspectiveCamera | OrthographicCamera,
  distance: number,
  height: number,
): number {
  return camera instanceof OrthographicCamera
    ? (camera.top - camera.bottom) / camera.zoom / height
    : (2 *
        Math.tan(MathUtils.degToRad(camera.fov) / 2) *
        Math.max(distance, 0)) /
        camera.zoom /
        height;
}

const DRAFT_IS_SLOW_S = 5 * 60;

/** *seconds* in words. */
export function duration(seconds: number): string {
  if (seconds < 60) return "less than a minute";
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) {
    return `about ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  }
  return `about ${Math.round(minutes / 60)} hours`;
}

/** The seconds a whole draft takes at the pace so far, when that is long
 * enough to ask whether to go on; null when not, or not known yet. */
export function slowDraft(samples: number, seconds: number): number | null {
  if (samples < 1) return null;
  const draft = (seconds / samples) * SAMPLES.draft;
  return draft > DRAFT_IS_SLOW_S ? draft : null;
}

/** What is left, in words, or null before the first pass has been timed. */
export function timeLeft(
  samples: number,
  wanted: number,
  seconds: number,
): string | null {
  if (samples < 1) return null;
  return `${duration((seconds / samples) * Math.max(wanted - samples, 0))} left`;
}

/** A file name for a picture of *name*. */
export function pictureName(name: string | undefined): string {
  const plain = (name ?? "")
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${plain === "" ? "Picture" : plain}.png`;
}
