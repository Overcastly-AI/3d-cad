/** Placing a line's point from a menu: on a known point, not at the pointer. */
import type { Point2D } from "./plane";
import { useSketchStore } from "./store";
import type { SketchEntity } from "./tools";

type Line = Extract<SketchEntity, { kind: "line" }>;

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

/** The segment the open line chain hangs from, or null before the first one. */
function lastSegment(): Line | null {
  const { tool, pending, snapAnchors, entities, past, editBusy } =
    useSketchStore.getState();
  if (tool !== "line" || pending.length !== 1) return null;
  if (past.length === 0 || editBusy) return null;
  const newest = entities.at(-1);
  // The chain's joint names the segment just drawn (`lineChain`).
  return newest?.kind === "line" &&
    snapAnchors.some(
      ({ ref }) => ref.entity === newest.id && ref.point === "end",
    )
    ? newest
    : null;
}

export const canUndoLastPoint = (): boolean => lastSegment() !== null;

/** Take the last point of an open line back and go on from the one before. */
export function undoLastPoint(): void {
  const segment = lastSegment();
  if (segment === null) return;
  const { chainStart, undo } = useSketchStore.getState();
  undo();
  placeExactly(segment.start);
  // Still the same chain, so clicking its first point still closes it.
  useSketchStore.setState({ chainStart });
}
