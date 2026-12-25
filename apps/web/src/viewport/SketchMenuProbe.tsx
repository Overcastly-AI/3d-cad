/**
 * Where on the sketch plane is this screen point, and back again. The right-
 * click menu is DOM and opens for a finger or a key press too, when no pointer
 * move has aimed the sketcher, so it asks the scene directly.
 */
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import {
  type Camera,
  OrthographicCamera,
  Plane,
  Raycaster,
  Vector2,
  Vector3,
} from "three";

import { PICK_TOLERANCE_PX } from "../sketch/pick";
import {
  type PlaneBasis,
  planeToWorld,
  type Point2D,
  worldToPlane,
} from "../sketch/plane";

export interface SketchProbe {
  /** The plane point (mm) under a client pixel, and the pick tolerance there. */
  planeAt: (
    clientX: number,
    clientY: number,
  ) => { point: Point2D; toleranceMm: number } | null;
  clientAt: (point: Point2D) => { x: number; y: number };
}

/** The live sketch's probe; null while no sketch is on screen. */
export const sketchProbe: { current: SketchProbe | null } = { current: null };

function createProbe(
  basis: PlaneBasis,
  camera: Camera,
  canvas: HTMLElement,
): SketchProbe {
  const plane = new Plane().setFromNormalAndCoplanarPoint(
    new Vector3(...basis.normal),
    new Vector3(...basis.origin),
  );
  return {
    planeAt: (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      const ray = new Raycaster();
      ray.setFromCamera(
        new Vector2(
          ((clientX - rect.left) / rect.width) * 2 - 1,
          1 - ((clientY - rect.top) / rect.height) * 2,
        ),
        camera,
      );
      const hit = ray.ray.intersectPlane(plane, new Vector3());
      if (hit === null) return null;
      const fov = "fov" in camera ? Number(camera.fov) : 0;
      const mmPerPx =
        camera instanceof OrthographicCamera
          ? 1 / camera.zoom
          : (2 *
              hit.distanceTo(ray.ray.origin) *
              Math.tan((fov * Math.PI) / 360)) /
            rect.height;
      return {
        point: worldToPlane(basis, [hit.x, hit.y, hit.z]),
        toleranceMm: PICK_TOLERANCE_PX * mmPerPx,
      };
    },
    clientAt: (point) => {
      const rect = canvas.getBoundingClientRect();
      const at = new Vector3(...planeToWorld(basis, point)).project(camera);
      return {
        x: rect.left + ((at.x + 1) / 2) * rect.width,
        y: rect.top + ((1 - at.y) / 2) * rect.height,
      };
    },
  };
}

export function SketchMenuProbe({ basis }: { basis: PlaneBasis }) {
  const camera = useThree((state) => state.camera);
  const canvas = useThree((state) => state.gl.domElement);
  useEffect(() => {
    const probe = createProbe(basis, camera, canvas);
    sketchProbe.current = probe;
    return () => {
      if (sketchProbe.current === probe) sketchProbe.current = null;
    };
  }, [basis, camera, canvas]);
  return null;
}
