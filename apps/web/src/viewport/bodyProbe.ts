/**
 * What part of the body is under this screen point. The right-click menu asks
 * the scene itself: the hover only follows pointer moves, so it is late after a
 * fast one, empty after Escape, and off while a command has the body.
 */
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import {
  type Camera,
  type Intersection,
  type Mesh,
  type Plane,
  Raycaster,
  type Scene,
  Vector2,
} from "three";

import { faceOrdinalOfTriangle } from "./glbGeometry";
import { capBodyTriangle } from "./sectionCapHit";
import { castKept, currentSectionClip } from "./sectionView";

/** The drawn body's name in the scene (`ModelMesh`). */
const BODY = "model-body";

export interface BodyHit {
  /** Its number in the mesh; null on a section's cut face, which is no face
   * of the part. */
  face: number | null;
  /** A face of the body that is drawn there, which says whose it is: the same
   * face, or on a cut face one of the body that is cut. */
  bodyFace: number | null;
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
  /** The section's plane while one is on. */
  clip: Plane | null,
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
  // The body's own raycast passes hidden bodies by. It knows nothing of the
  // section: the ray has to be narrowed to the half that is kept.
  const hits: Intersection[] = [];
  castKept(ray, clip, () => ray.intersectObject(body, false, hits));
  const [hit] = hits;
  if (hit === undefined) return null;
  const faceOf = (triangle: number | null | undefined) =>
    triangle == null ? null : faceOrdinalOfTriangle(body.geometry, triangle);
  const face = faceOf(hit.faceIndex);
  return { face, bodyFace: face ?? faceOf(capBodyTriangle(hit)) };
}

/** In the viewport's canvas. */
export function BodyMenuProbe(): null {
  const get = useThree((state) => state.get);
  useEffect(() => {
    const probe: BodyProbe = (x, y) => {
      const { scene, camera, gl } = get();
      return hitBody(scene, camera, gl.domElement, x, y, currentSectionClip());
    };
    bodyProbe.current = probe;
    return () => {
      if (bodyProbe.current === probe) bodyProbe.current = null;
    };
  }, [get]);
  return null;
}
