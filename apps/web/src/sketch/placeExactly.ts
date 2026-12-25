/** Placing a line's point from a menu: on a known point, not at the pointer. */
import type { EntityPointRef } from "./constraints";
import { datumFrame, withDatums } from "./datum";
import { pickAnchor } from "./pick";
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

/** The last segment the open line chain placed; null while it has none. */
function lastSegment(): Line | null {
  const { tool, pending, chainIds, entities, past, editBusy } =
    useSketchStore.getState();
  if (tool !== "line" || pending.length !== 1) return null;
  if (past.length === 0 || editBusy) return null;
  const segment = entities.find(({ id }) => id === chainIds.at(-1));
  return segment?.kind === "line" ? segment : null;
}

export const canUndoLastPoint = (): boolean => lastSegment() !== null;

/** What the start of `line` was joined to when it was drawn. */
function startJoint(line: Line): EntityPointRef | null {
  const isStart = (ref: EntityPointRef) =>
    ref.entity === line.id && ref.point === "start";
  for (const c of useSketchStore.getState().constraints) {
    if (c.kind !== "coincident") continue;
    if (isStart(c.a)) return c.b;
    if (isStart(c.b)) return c.a;
  }
  return null;
}

/**
 * Take the last point of an open line back and go on from the one before.
 *
 * Everything is found by NAME: which segments are the chain's (`chainIds`) and
 * what the next one starts on. Places do not answer either, since a solve moves
 * the drawing while undo brings it back as it was before the solve.
 */
export function undoLastPoint(): void {
  const segment = lastSegment();
  if (segment === null) return;
  const { chainStart, chainIds } = useSketchStore.getState();
  const left = chainIds.slice(0, -1);
  const previous = left.at(-1);
  const ref: EntityPointRef | null =
    previous === undefined
      ? startJoint(segment)
      : { entity: previous, point: "end" };
  // A length typed for the segment is an edit of its own, taken back with it.
  while (
    useSketchStore.getState().entities.some(({ id }) => id === segment.id)
  ) {
    const { past, undo } = useSketchStore.getState();
    if (past.length === 0) return;
    undo();
  }
  const { entities, datumFrameHalfMm } = useSketchStore.getState();
  const drawn = withDatums(entities, datumFrame(datumFrameHalfMm));
  const at =
    ref === null
      ? null
      : pickAnchor({ kind: "point", ...ref }, drawn, segment.start);
  const from = at ?? chainStart ?? segment.start;
  useSketchStore.setState({
    pending: [from],
    snapAnchors: at === null || ref === null ? [] : [{ at, ref }],
    // Still the same chain, so clicking its first point still closes it.
    chainStart: previous === undefined ? from : chainStart,
    chainIds: left,
  });
}
