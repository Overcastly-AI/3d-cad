/**
 * Finds the component the pointer rests on, for its name (`NameLabel`). The ray
 * is cast once the pointer is still, not on every move: a large assembly is
 * slow to search, and a name that flickers past on the way is only noise.
 */
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";

import { bodiesAt } from "./AssemblyMenuProbe";
import { useHovered } from "./NameLabel";

/** How long the pointer rests before the name shows, in ms. */
const REST = 150;

export function ComponentHover() {
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const gl = useThree((state) => state.gl);
  useEffect(() => {
    const canvas = gl.domElement;
    let timer = 0;
    const show = (id: string | null) => {
      if (useHovered.getState().id !== id) useHovered.setState({ id });
    };
    const leave = () => {
      window.clearTimeout(timer);
      show(null);
    };
    const move = (event: PointerEvent) => {
      window.clearTimeout(timer);
      // A finger has nothing to rest, and a drag is turning the view.
      if (event.pointerType === "touch" || event.buttons !== 0) {
        show(null);
        return;
      }
      const { clientX, clientY } = event;
      timer = window.setTimeout(
        () =>
          show(
            bodiesAt({ camera, scene, gl }, clientX, clientY)[0]?.instanceId ??
              null,
          ),
        REST,
      );
    };
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerleave", leave);
    canvas.addEventListener("pointerdown", leave);
    canvas.addEventListener("wheel", leave, { passive: true });
    return () => {
      leave();
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("pointerdown", leave);
      canvas.removeEventListener("wheel", leave);
    };
  }, [camera, scene, gl]);
  return null;
}
