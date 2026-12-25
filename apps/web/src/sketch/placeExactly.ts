/** Placing a line's point from a menu: on a known point, not at the pointer. */
import type { Point2D } from "./plane";
import { useSketchStore } from "./store";

const NEAR_MM = 1e-3;

/**
 * Click exactly on `at` with the tool in hand. It goes through `aim` as a real
 * click does, so a line started on a point is tied to it; if aiming would pull
 * the point elsewhere (the grid), it is placed as it is.
 */
function placeExactly(at: Point2D): void {
  const { aim, placeAt } = useSketchStore.getState();
  const snapped = aim(at, NEAR_MM, { suppressed: false, axisLock: false });
  placeAt(
    Math.hypot(snapped.x - at.x, snapped.y - at.y) <= NEAR_MM
      ? snapped
      : aim(at, NEAR_MM, { suppressed: true, axisLock: false }),
  );
}

/** Start the Line tool with its first point on `at`. */
export function lineFrom(at: Point2D): void {
  useSketchStore.getState().setTool("line");
  placeExactly(at);
}
