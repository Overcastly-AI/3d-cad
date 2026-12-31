/** What the viewport shows, for a picture to be made of it. */
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import type { Camera, Scene } from "three";

import type { Pixels } from "./picture";

export interface PictureView {
  scene: Scene;
  camera: Camera;
  /** The viewport, in device pixels. */
  pixels: Pixels;
}

let read: (() => PictureView) | null = null;

/** The view on screen right now, or null while there is no viewport. */
export const currentView = (): PictureView | null => read?.() ?? null;

let settled: (() => boolean) | null = null;
const SETTLE_MS = 2_000;

/** The canvas is as large as its place in the page. The drawer a picture is
 * asked for in narrows the view, and the canvas follows a moment later. */
export async function viewSettled(signal: AbortSignal): Promise<void> {
  const until = performance.now() + SETTLE_MS;
  while (
    !signal.aborted &&
    settled?.() === false &&
    performance.now() < until
  ) {
    await new Promise((next) => setTimeout(next, 16));
  }
}

/** In the viewport's canvas. */
export function PictureSource(): null {
  const get = useThree((state) => state.get);
  useEffect(() => {
    const own = () => {
      const { scene, camera, gl } = get();
      const { width, height } = gl.domElement;
      return { scene, camera, pixels: { width, height } };
    };
    const fits = () => {
      const { gl, size } = get();
      const place = gl.domElement.parentElement?.getBoundingClientRect();
      return (
        place === undefined ||
        (Math.abs(place.width - size.width) < 1 &&
          Math.abs(place.height - size.height) < 1)
      );
    };
    read = own;
    settled = fits;
    return () => {
      if (read === own) read = null;
      if (settled === fits) settled = null;
    };
  }, [get]);
  return null;
}
