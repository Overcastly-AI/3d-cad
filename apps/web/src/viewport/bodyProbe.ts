/**
 * What part of the body is under this screen point. The right-click menu asks
 * the scene itself: the hover only follows pointer moves, so it is late after a
 * fast one, empty after Escape, and off while a command has the body.
 */
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { type Camera, type Mesh, Raycaster, type Scene, Vector2 } from "three";

import { faceOrdinalOfTriangle } from "./glbGeometry";

/** The drawn body's name in the scene (`ModelMesh`). */
const BODY = "model-body";

export interface BodyHit {
  /** Its number in the mesh; null on a cut face, which is no face of it. */
  face: number | null;
}

/** The body at a client pixel; null over empty space. */
export type BodyProbe = (clientX: number, clientY: number) => BodyHit | null;

/** The live 3D view's probe; null while there is none. */
export const bodyProbe: { current: BodyProbe | null } = { current: null };

export function hitBody(
  scene: Scene,
  camera: Camera,
  canvas: HTMLElement,
  clientX: number,
  clientY: number,
): BodyHit | null {
  const body = scene.getObjectByName(BODY) as Mesh | undefined;
  if (body === undefined) return null;
  const rect = canvas.getBoundingClientRect();
  const ray = new Raycaster();
  camera.updateMatrixWorld();
  ray.setFromCamera(
    new Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((clientY - rect.top) / rect.height) * 2,
    ),
    camera,
  );
  // Its own raycast: hidden bodies and what a section cut away are not there.
  const [hit] = ray.intersectObject(body, false);
  if (hit === undefined) return null;
  return {
    face:
      hit.faceIndex == null
        ? null
        : faceOrdinalOfTriangle(body.geometry, hit.faceIndex),
  };
}

/** In the viewport's canvas. */
export function BodyMenuProbe(): null {
  const get = useThree((state) => state.get);
  useEffect(() => {
    const probe: BodyProbe = (x, y) => {
      const { scene, camera, gl } = get();
      return hitBody(scene, camera, gl.domElement, x, y);
    };
    bodyProbe.current = probe;
    return () => {
      if (bodyProbe.current === probe) bodyProbe.current = null;
    };
  }, [get]);
  return null;
}
