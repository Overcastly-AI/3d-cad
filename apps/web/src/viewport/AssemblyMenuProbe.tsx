/**
 * Which component is under this screen point. The right-click menu opens for a
 * finger or a held press too, so it asks the scene instead of a hover.
 */
import { type RootState, useThree } from "@react-three/fiber";
import { type MutableRefObject, useEffect } from "react";
import { type Object3D, Raycaster, Vector2 } from "three";

import { type ComponentHit, componentUnder } from "./componentUnder";

/** The component at a client pixel, where `selectedId` wins a tie, and what is
 * drawn of it there: itself, or the part of a sub-assembly. */
export type ComponentProbe = (
  clientX: number,
  clientY: number,
  selectedId: string | null,
) => { componentId: string; occurrenceId: string } | null;

/** What `InstanceMesh` writes on a body: the component, and the part of it. */
export interface BodyMark {
  componentId?: string | undefined;
  instanceId?: string | undefined;
}
const markOf = (object: Object3D) => object.userData as BodyMark;

/** Every component's body under a client pixel, nearest first. */
export function bodiesAt(
  { camera, scene, gl }: Pick<RootState, "camera" | "scene" | "gl">,
  clientX: number,
  clientY: number,
): (ComponentHit & { instanceId: string | null })[] {
  const rect = gl.domElement.getBoundingClientRect();
  const ray = new Raycaster();
  ray.setFromCamera(
    new Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((clientY - rect.top) / rect.height) * 2,
    ),
    camera,
  );
  // Only the bodies: their edges and the pick marks are not components.
  const bodies: Object3D[] = [];
  scene.traverseVisible((object) => {
    if (markOf(object).componentId !== undefined) bodies.push(object);
  });
  return ray.intersectObjects(bodies, false).flatMap(({ object, distance }) => {
    const { componentId, instanceId = null } = markOf(object);
    return componentId === undefined
      ? []
      : [{ componentId, instanceId, distance }];
  });
}

export function AssemblyMenuProbe({
  probeRef,
}: {
  probeRef: MutableRefObject<ComponentProbe | null>;
}) {
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const gl = useThree((state) => state.gl);
  useEffect(() => {
    probeRef.current = (clientX, clientY, selectedId) => {
      const bodies = bodiesAt({ camera, scene, gl }, clientX, clientY);
      const componentId = componentUnder(bodies, selectedId);
      if (componentId === null) return null;
      const body = bodies.find((hit) => hit.componentId === componentId);
      return { componentId, occurrenceId: body?.instanceId ?? componentId };
    };
    return () => {
      probeRef.current = null;
    };
  }, [camera, scene, gl, probeRef]);
  return null;
}
