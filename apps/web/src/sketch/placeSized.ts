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
import { chainAngleReference, withoutRedundantClosing } from "./lineChain";
import { originIdentity } from "./originName";
import { typedJoin } from "./pointEntry";
import { axisInferenceHint, inferredAxisConstraints } from "./snap";
import { slotSidePoint, slotWidthAt } from "./slot";
import { typedSpan } from "./slotStep";
import { useSketchStore } from "./store";

export function placeSized(
  values: DrawDimensionValues,
  expressions: DrawDimensionExpressions,
): void {
  const state = useSketchStore.getState();
  const shape = drawShapeOf(state.tool);
  const from = state.pending[0];
  if (shape === null || from === undefined) return;
  if (shape === "slot") return placeSlotSized(values, expressions);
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
  // The side that lands back on the chain's first point closes the loop.
  const start = state.chainStart;
  const closes =
    join !== null &&
    start !== null &&
    Math.hypot(join.at.x - start.x, join.at.y - start.y) < 1e-9;
  useSketchStore.getState().placeAt(join?.at ?? end);
  const drawnId = useSketchStore.getState().drawDimension?.ids[0];
  const closingId = closes ? drawnId : undefined;
  useSketchStore.setState({ snapSuppressed, axisLock });
  useSketchStore.getState().commitDrawDimensions(values, expressions);
  // ...and then the coincident fixes it: its typed numbers would say it twice
  // (TYPED-RECT-OVERCONSTRAINED).
  if (closingId !== undefined) {
    const after = useSketchStore.getState();
    useSketchStore.setState({
      constraints: withoutRedundantClosing(
        after.entities,
        after.constraints,
        closingId,
      ),
    });
  }
  // A length typed along the axis the aim was holding: the line is as
  // horizontal or vertical as a clicked one, and says so (LINE-AXIS-SNAP).
  // Off after a join, which already fixes the end, and under Ctrl/Cmd.
  if (join === null && !snapSuppressed && values.angle === undefined) {
    const after = useSketchStore.getState();
    const axis = inferredAxisConstraints(
      after.entities.filter((entity) => entity.id === drawnId),
      { gridStepMm: 0, toleranceMm: 0, suppressed: false },
      after.constraints,
    );
    if (axis.length > 0) {
      useSketchStore.setState({
        constraints: [...after.constraints, ...axis],
        hint: axisInferenceHint(axis),
      });
    }
  }
  // The rubber band goes back to the POINTER, which has not moved: the next
  // segment's side is where the hand is, not the end just typed.
  if (shape === "line" && aimRaw !== null) {
    useSketchStore.getState().aim(aimRaw, aimToleranceMm, {
      suppressed: snapSuppressed,
      axisLock,
    });
  }
}

/**
 * A slot's typed step: the center line's length and angle put the second
 * center down and are kept for the slot (`slotSpan`); the width finishes it.
 * An empty box takes the size the pointer shows.
 */
function placeSlotSized(
  values: DrawDimensionValues,
  expressions: DrawDimensionExpressions,
): void {
  const store = useSketchStore.getState;
  const { pending, cursor, aimRaw, aimToleranceMm, snapSuppressed, axisLock } =
    store();
  const [from, second] = pending;
  if (from === undefined) return;
  const pointer = cursor ?? second ?? from;
  const exactly = { suppressed: true, axisLock: false };
  if (second === undefined) {
    const to = resizedTo("slot", from, pointer, values);
    store().placeAt(store().aim(to, 0, exactly));
    if (store().pending.length > 1) {
      useSketchStore.setState({
        slotSpan: typedSpan(from, to, values, expressions, snapSuppressed),
      });
    }
  } else {
    const width = values.width ?? slotWidthAt(from, second, pointer);
    const side = slotSidePoint(from, second, pointer, width);
    store().placeAt(store().aim(side, 0, exactly));
    store().commitDrawDimensions(values, expressions);
  }
  // Back to the pointer, which has not moved: the width follows the hand.
  useSketchStore.setState({ snapSuppressed, axisLock });
  if (aimRaw !== null) {
    store().aim(aimRaw, aimToleranceMm, {
      suppressed: snapSuppressed,
      axisLock,
    });
  }
}
