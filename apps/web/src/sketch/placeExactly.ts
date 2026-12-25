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

/** The segment the open line chain hangs from, or null before the first one. */
function lastSegment(): Line | null {
  const { tool, pending, chainStart, snapAnchors, entities, past, editBusy } =
    useSketchStore.getState();
  const [from] = pending;
  if (tool !== "line" || pending.length !== 1 || from === undefined) {
    return null;
  }
  if (past.length === 0 || editBusy) return null;
  // Only the chain's first point is down. It may sit on the end of an older
  // line, which is not this chain's to take back.
  if (from.x === chainStart?.x && from.y === chainStart.y) return null;
  // The chain's joint names the segment just drawn (`lineChain`).
  const joint = snapAnchors.find(({ ref }) => ref.point === "end");
  const segment = entities.find(({ id }) => id === joint?.ref.entity);
  return segment?.kind === "line" ? segment : null;
}

export const canUndoLastPoint = (): boolean => lastSegment() !== null;

/** What the start of `line` was joined to when it was drawn. */
function startJoints(line: Line): EntityPointRef[] {
  const isStart = (ref: EntityPointRef) =>
    ref.entity === line.id && ref.point === "start";
  return useSketchStore
    .getState()
    .constraints.flatMap((c) =>
      c.kind !== "coincident"
        ? []
        : isStart(c.a)
          ? [c.b]
          : isStart(c.b)
            ? [c.a]
            : [],
    );
}

/**
 * Take the last point of an open line back and go on from the one before.
 *
 * The point before is found through the JOINT, not by its coordinates: undo
 * brings the earlier line back as it was drawn, while the segment taken back
 * may since have been moved by a solve, so the two need not touch any more.
 */
export function undoLastPoint(): void {
  const segment = lastSegment();
  if (segment === null) return;
  const { chainStart } = useSketchStore.getState();
  const joints = startJoints(segment);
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
  const snapAnchors = joints.flatMap((ref) => {
    const at = pickAnchor({ kind: "point", ...ref }, drawn, segment.start);
    return at === null ? [] : [{ at, ref }];
  });
  const from = snapAnchors[0]?.at ?? chainStart ?? segment.start;
  useSketchStore.setState({
    pending: [from],
    snapAnchors: snapAnchors.slice(0, 1),
    // Still the same chain, so clicking its first point still closes it.
    chainStart: chainStart ?? from,
  });
}
