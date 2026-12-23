import { useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useSyncExternalStore } from "react";

/** A store whose only news is "the page has just committed". */
function createPageCommits() {
  const listeners = new Set<() => void>();
  let count = 0;
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    count: () => count,
    announce: () => {
      count += 1;
      for (const listener of listeners) listener();
    },
  };
}

/**
 * A PAGE RE-RENDER IS NOT A RESIZE, but the canvas must still commit WITH it.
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
 *
 * ## What the redundant set was also doing
 *
 * The canvas is a separate React root. A drag on a gauge puts the grip's live
 * value in that root and the field's value in the page's, each at pointer-move
 * priority, so the two roots commit in whichever tasks they get. Writing the
 * size notified `useThree` readers, and a `useSyncExternalStore` update always
 * takes the sync lane, which carries the root's other pending updates with it:
 * the canvas committed in the very next task after the page, live value
 * included. With the write merely dropped, the field ran up to three frames
 * ahead of the grip (`craft9c-hole-gauge.spec.ts`, contract β).
 *
 * So an unchanged size still announces the page's commit, to this component
 * alone. That books the same urgent commit for every gauge, manipulator and
 * tag in the canvas, and draws only if one of them really changed. (r3f's
 * reconciler has no microtask support, so it is a task and not the same turn.)
 */
export function SteadySize(): null {
  const set = useThree((state) => state.set);
  const get = useThree((state) => state.get);
  const pageCommits = useMemo(createPageCommits, []);
  useSyncExternalStore(pageCommits.subscribe, pageCommits.count);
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
        ) {
          pageCommits.announce();
          return;
        }
        setSize(width, height, top, left);
      },
    });
    return () => set({ setSize });
  }, [get, pageCommits, set]);
  return null;
}
