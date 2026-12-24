import { useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";

import { useSketchStore } from "../sketch/store";
import { CAMERA_FOV_DEG } from "./cameraFraming";
import {
  distanceForOrthoZoom,
  orthoClipPlanes,
  orthoFrustum,
  orthoZoomForDistance,
} from "./projection";
import { type Projection, useViewCommandStore } from "./viewCommands";

/**
 * THE PROJECTION RIG (ORTHO-1) — swaps the scene camera between a perspective
 * and an orthographic one, preserving pose, target and apparent size.
 *
 * Why a swap rather than a flag: three.js models the two projections as two
 * CLASSES, so there is nothing to toggle on one camera. Everything that reads
 * the camera — the pick raycaster, the fit, the reference cube's orientation
 * feed — goes through `state.camera`, so replacing that one object is the only
 * change any of them needs, and none of them has to learn a mode.
 *
 * Two things this has to get right, both invisible until they are wrong:
 *
 *  · APPARENT SIZE. Distance frames a perspective camera; zoom frames a
 *    parallel one. `projection.ts` converts between them so the swap changes
 *    the convergence of the edges and NOTHING else — a subject that filled the
 *    frame still fills it. A swap that also resized would read as the viewport
 *    losing the part, and the user would blame the button.
 *  · THE ORBIT TARGET. drei's `OrbitControls` rebuilds its controls object when
 *    the default camera changes (`useMemo(..., [explCamera])`), and a fresh
 *    OrbitControls targets the WORLD ORIGIN. On a part modelled away from the
 *    origin that silently re-centres the orbit on empty bench. So the target is
 *    carried across the swap by hand and restored once the new controls exist.
 *
 * A SKETCH IS DRAWN IN PARALLEL (SKETCH-VIEW), whatever the modeller chose for
 * the part, so a body off the plane lines up with the sketch; `sketchPark.ts`
 * frames it by zoom. The plane pick before it is a studio view and stays in
 * perspective. The modeller's choice is restored when the camera comes back.
 * The projection control leaves with the view rail; the reference CUBE stays
 * (CRAFT-6), and `AuthoringViewCube` freezes the choice so a facet pick cannot
 * bank another.
 */
export function ProjectionRig({
  owns,
  onProjection,
}: {
  owns: boolean;
  onProjection: (projection: Projection) => void;
}): null {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const set = useThree((state) => state.set);
  const invalidate = useThree((state) => state.invalidate);
  const controls = useThree(
    (state) => state.controls,
  ) as OrbitControlsImpl | null;
  const chosen = useViewCommandStore((state) => state.projection);
  const drawing = useSketchStore((state) => state.mode === "draw");
  const projection: Projection = owns
    ? chosen
    : drawing
      ? "orthographic"
      : "perspective";

  /** The camera r3f built for the Canvas — reused, never rebuilt. */
  const perspective = useRef<PerspectiveCamera | null>(null);
  if (perspective.current === null && camera instanceof PerspectiveCamera) {
    perspective.current = camera;
  }
  const orthographic = useRef<OrthographicCamera | null>(null);
  /** The orbit target to restore once drei has rebuilt its controls. */
  const carriedTarget = useRef<Vector3 | null>(null);

  useEffect(() => {
    const wantsParallel = projection === "orthographic";
    if (wantsParallel === camera instanceof OrthographicCamera) return;
    const target = controls?.target.clone() ?? new Vector3();
    const offset = camera.position.clone().sub(target);
    const distance = Math.max(offset.length(), 1e-3);
    const direction =
      offset.lengthSq() > 1e-12 ? offset.normalize() : new Vector3(0, 0, 1);

    let next: PerspectiveCamera | OrthographicCamera;
    if (wantsParallel) {
      const ortho = (orthographic.current ??= new OrthographicCamera());
      const frustum = orthoFrustum(size.width, size.height);
      ortho.left = frustum.left;
      ortho.right = frustum.right;
      ortho.top = frustum.top;
      ortho.bottom = frustum.bottom;
      const zoom = orthoZoomForDistance(size.height, distance, CAMERA_FOV_DEG);
      if (zoom > 0) ortho.zoom = zoom;
      const planes = orthoClipPlanes(distance, distance);
      ortho.near = planes.near;
      ortho.far = planes.far;
      ortho.position.copy(camera.position);
      ortho.up.copy(camera.up);
      ortho.quaternion.copy(camera.quaternion);
      ortho.updateProjectionMatrix();
      next = ortho;
    } else {
      const persp = perspective.current;
      if (persp === null) return;
      const zoom = camera instanceof OrthographicCamera ? camera.zoom : 0;
      const back = distanceForOrthoZoom(size.height, zoom, CAMERA_FOV_DEG);
      persp.position
        .copy(target)
        .add(direction.multiplyScalar(back > 0 ? back : distance));
      persp.up.copy(camera.up);
      persp.quaternion.copy(camera.quaternion);
      persp.aspect = size.width / Math.max(size.height, 1);
      persp.updateProjectionMatrix();
      next = persp;
    }
    carriedTarget.current = target;
    set({ camera: next });
    invalidate();
  }, [projection, camera, controls, size, set, invalidate]);

  // Give the rebuilt controls their target back (see the doc comment). Guarded
  // on `controls.object`, so it can only ever write into controls that already
  // belong to the new camera.
  useEffect(() => {
    const target = carriedTarget.current;
    if (target === null || controls === null || controls.object !== camera) {
      return;
    }
    carriedTarget.current = null;
    controls.target.copy(target);
    controls.update();
    invalidate();
  }, [controls, camera, invalidate]);

  // The stamp is derived from the CAMERA, never from the store: a readout that
  // reported the intent would agree with itself even if the swap never
  // happened, which is the one failure this feature has to be able to fail on.
  useEffect(() => {
    onProjection(
      camera instanceof OrthographicCamera ? "orthographic" : "perspective",
    );
  }, [camera, onProjection]);

  return null;
}
