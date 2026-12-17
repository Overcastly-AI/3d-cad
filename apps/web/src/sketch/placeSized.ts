/**
 * A shape typed WHILE it is being drawn (FB-16 "typing" state), placed: the
 * click's own path (`aim`, `placeAt`) with snaps held off, because the end is
 * where the numbers put it, not where the pointer is; then the typed values
 * are recorded as dimensions through the drawn shape's own cells.
 *
 * For a line this is every segment after the chain's first point (BENCH-12
 * shaft note 1): length and angle, the angle read from the X axis or from the
 * segment the chain continues (SKETCH-LINE-ANGLE), on the pointer's side.
 * Split out of `DrawDimensionTag.tsx` so the store-level behaviour is tested
 * without mounting a canvas.
 */
import {
  drawShapeOf,
  resizedTo,
  type DrawDimensionExpressions,
  type DrawDimensionValues,
} from "./drawDimensions";
import { chainAngleReference } from "./lineChain";
import { originIdentity } from "./origin";
import { typedJoin } from "./pointEntry";
import { useSketchStore } from "./store";

export function placeSized(
  values: DrawDimensionValues,
  expressions: DrawDimensionExpressions,
): void {
  const state = useSketchStore.getState();
  const shape = drawShapeOf(state.tool);
  const from = state.pending[0];
  if (shape === null || from === undefined) return;
  // The same reference `placeAt` gives the drawn draft, found before the
  // click spends the chain's joint anchor.
  const reference = chainAngleReference(
    state.tool,
    state.pending,
    state.chainStart,
    state.snapAnchors,
    state.entities,
  );
  const end = resizedTo(shape, from, state.cursor ?? from, values, reference);
  const { snapSuppressed, axisLock, aimRaw, aimToleranceMm } = state;
  state.aim(end, 0, { suppressed: true, axisLock: false });
  // A typed segment that lands on a drawn point JOINS it, as a typed X / Y
  // does (TYPED-POLYLINE-UNJOINED): typing the last side of a profile back
  // onto its first corner closes the loop with a coincident.
  const join =
    shape === "line"
      ? typedJoin(state.entities, end, originIdentity(state.plane).label)
      : null;
  if (join !== null) useSketchStore.setState({ snapCandidate: join });
  useSketchStore.getState().placeAt(join?.at ?? end);
  useSketchStore.setState({ snapSuppressed, axisLock });
  useSketchStore.getState().commitDrawDimensions(values, expressions);
  // The rubber band goes back to the POINTER, which has not moved: the next
  // segment's side is where the hand is, not the end just typed.
  if (shape === "line" && aimRaw !== null) {
    useSketchStore.getState().aim(aimRaw, aimToleranceMm, {
      suppressed: snapSuppressed,
      axisLock,
    });
  }
}
