/**
 * A component's edges: the part workspace's ink (`EdgeInk`) while the component
 * is big enough on screen to read, and the same colour as plain one-pixel lines
 * once it is not.
 *
 * Wide lines draw each segment as its own little quad. Several hundred copies,
 * each a few pixels tall, spent nine tenths of the frame on ink nobody could
 * tell from a hairline. Off-screen components are culled and an on-screen one
 * past the threshold is large, so the wide ink is bounded by the screen, not by
 * the count of components.
 */
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  type Camera,
  type Group,
  LineBasicMaterial,
  type Sphere,
  Vector3,
} from "three";

import { EdgeInk } from "./EdgeInk";
import { NO_RAYCAST } from "./pickRaycast";
import type { InstanceGeometry } from "./useInstanceGeometries";

/** A component under this many CSS px across is drawn with hairlines. */
export const WIDE_INK_MIN_PX = 48;

const centre = new Vector3();

/** How wide a sphere at `centre` (world) is on screen, in CSS px. */
export function screenSizePx(
  centre: Vector3,
  radius: number,
  camera: Camera,
  viewportHeight: number,
): number {
  const scale = (camera.projectionMatrix.elements[5] * viewportHeight) / 2;
  if ("isOrthographicCamera" in camera) return 2 * radius * scale;
  const depth = -centre.applyMatrix4(camera.matrixWorldInverse).z;
  // Around or behind the eye: as large as it gets.
  return depth <= radius ? Infinity : (2 * radius * scale) / depth;
}

export function InstanceInk({
  geometry,
  color,
  widthPx,
  opacity,
}: {
  geometry: InstanceGeometry;
  color: string;
  widthPx: number;
  opacity: number;
}) {
  const wide = useRef<Group>(null);
  const hair = useRef<Group>(null);
  const material = useMemo(() => new LineBasicMaterial(), []);
  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => {
    material.color.set(color);
    material.toneMapped = false;
    material.transparent = opacity < 1;
    material.opacity = opacity;
    material.depthWrite = opacity >= 1;
    material.needsUpdate = true;
  }, [material, color, opacity]);

  useFrame(({ camera, size }) => {
    if (wide.current === null || hair.current === null) return;
    const { surface } = geometry;
    if (surface.boundingSphere === null) surface.computeBoundingSphere();
    const sphere = surface.boundingSphere as Sphere;
    centre.copy(sphere.center);
    wide.current.localToWorld(centre);
    const big =
      screenSizePx(centre, sphere.radius, camera, size.height) >=
      WIDE_INK_MIN_PX;
    wide.current.visible = big;
    hair.current.visible = !big;
  });

  return (
    <>
      <group ref={wide}>
        <EdgeInk
          geometry={geometry.edges}
          color={color}
          widthPx={widthPx}
          opacity={opacity}
        />
      </group>
      <group ref={hair}>
        <lineSegments
          geometry={geometry.hairlines}
          material={material}
          raycast={NO_RAYCAST}
          dispose={null}
        />
      </group>
    </>
  );
}
