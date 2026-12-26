/**
 * Which component is under this screen point. The right-click menu opens for a
 * finger or a held press too, so it asks the scene instead of a hover.
 */
import { useThree } from "@react-three/fiber";
import { type MutableRefObject, useEffect } from "react";
import { type Object3D, Raycaster, Vector2 } from "three";

import { type ComponentHit, componentUnder } from "./componentUnder";

/** The component at a client pixel; `selectedId` wins a tie. */
export type ComponentProbe = (
  clientX: number,
  clientY: number,
  selectedId: string | null,
) => string | null;

const componentOf = (object: Object3D): string | undefined =>
  (object.userData as { componentId?: string }).componentId;

export function AssemblyMenuProbe({
  probeRef,
}: {
  probeRef: MutableRefObject<ComponentProbe | null>;
}) {
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const canvas = useThree((state) => state.gl.domElement);
  useEffect(() => {
    probeRef.current = (clientX, clientY, selectedId) => {
      const rect = canvas.getBoundingClientRect();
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
        if (componentOf(object) !== undefined) bodies.push(object);
      });
      const hits = ray
        .intersectObjects(bodies, false)
        .flatMap(({ object, distance }): ComponentHit[] => {
          const componentId = componentOf(object);
          return componentId === undefined ? [] : [{ componentId, distance }];
        });
      return componentUnder(hits, selectedId);
    };
    return () => {
      probeRef.current = null;
    };
  }, [camera, scene, canvas, probeRef]);
  return null;
}
