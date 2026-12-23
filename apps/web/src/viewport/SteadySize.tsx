import { useThree } from "@react-three/fiber";
import { useLayoutEffect } from "react";

/**
 * A PAGE RE-RENDER IS NOT A RESIZE.
 *
 * r3f re-runs `configure` on every React render of `<Canvas>`, and sets the
 * size again unless it equals the last one. It never does: `Canvas` passes the
 * whole measured rect (`x`, `right`, `bottom`...) and the stored size has only
 * four of those keys, so the check fails on an unchanged box
 * (`@react-three/fiber@9.6.1`). Every re-render of the page around the
 * viewport, such as a late query answering, therefore redrew the scene and
 * re-ran everything that depends on `size`. On a settled `demand` scene that
 * is a full render nobody asked for; the orbit's inertia used to hide it.
 *
 * This wraps the store's `setSize` so that only a changed size sets it.
 */
export function SteadySize(): null {
  const set = useThree((state) => state.set);
  const get = useThree((state) => state.get);
  useLayoutEffect(() => {
    const setSize = get().setSize;
    set({
      setSize: (width, height, top = 0, left = 0) => {
        const size = get().size;
        if (
          size.width === width &&
          size.height === height &&
          size.top === top &&
          size.left === left
        )
          return;
        setSize(width, height, top, left);
      },
    });
    return () => set({ setSize });
  }, [get, set]);
  return null;
}
