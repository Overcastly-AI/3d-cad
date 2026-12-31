import { useThree } from "@react-three/fiber";
import { useLayoutEffect } from "react";
import type { Object3D } from "three";

/**
 * Draws a frame when an object leaves the scene, however deep. With
 * `frameloop="demand"`, r3f asks for one when an object is added or changed
 * but not when it is removed (`removeChild` unlinks the child before
 * `invalidateInstance`, which then returns): a cancelled command's preview
 * stayed on screen until the view was turned.
 *
 * It listens to three's own events. A frame per page render would do as well,
 * but a page renders for answers that change nothing in the view, and a
 * settled scene is not to be drawn for those.
 */
export function DrawOnRemoval() {
  const scene = useThree((state) => state.scene);
  const invalidate = useThree((state) => state.invalidate);
  useLayoutEffect(() => {
    const removed = () => invalidate();
    const watch = (object: Object3D) => {
      object.addEventListener("childadded", added);
      object.addEventListener("childremoved", removed);
    };
    const added = ({ child }: { child: Object3D }) => child.traverse(watch);
    scene.traverse(watch);
    return () =>
      scene.traverse((object) => {
        object.removeEventListener("childadded", added);
        object.removeEventListener("childremoved", removed);
      });
  }, [invalidate, scene]);
  return null;
}
