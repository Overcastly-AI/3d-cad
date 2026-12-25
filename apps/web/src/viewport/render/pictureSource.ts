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

/** In the viewport's canvas. */
export function PictureSource(): null {
  const get = useThree((state) => state.get);
  useEffect(() => {
    const own = () => {
      const { scene, camera, gl } = get();
      const { width, height } = gl.domElement;
      return { scene, camera, pixels: { width, height } };
    };
    read = own;
    return () => {
      if (read === own) read = null;
    };
  }, [get]);
  return null;
}
