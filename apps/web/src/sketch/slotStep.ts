/**
 * One click of the Slot tool, as the store's next state: pure, no store.
 *
 * A slot takes three clicks where the store's `placeAt` is written for shapes
 * of two, and differs in what each click says:
 *
 *  - the second click settles the center line. What was typed for it (length,
 *    angle) and whether it runs along an axis are kept in `slotSpan` until the
 *    width lands, so the whole slot is one edit, and one undo.
 *  - the third click is a WIDTH, not a place: what it snapped to joins nothing.
 */
import { exactAxis, commitDraft } from "./drawCommit";
import {
  drawDimensionFields,
  shapeRigidity,
  slotWidthField,
  type DrawDimensionExpressions,
  type DrawDimensionValues,
} from "./drawDimensions";
import { withGroundedJoins } from "./groundedJoins";
import { slotWidthAt } from "./slot";
import { inferredAxisConstraints, snapAnchorOf } from "./snap";
import type { Point2D } from "./plane";
import type { SketchState } from "./store";
import { placePoint } from "./tools";

/** What the first two clicks said about the center line. */
export interface SlotSpan {
  /** Typed length and angle, and the formulas they came from. */
  values: DrawDimensionValues;
  expressions: DrawDimensionExpressions;
  axis: "horizontal" | "vertical" | null;
}

const AXIS_HINT = {
  horizontal:
    "Horizontal inferred for the slot. Delete its mark to drop it, or hold Ctrl/Cmd while drawing.",
  vertical:
    "Vertical inferred for the slot. Delete its mark to drop it, or hold Ctrl/Cmd while drawing.",
} as const;

/** The axis a clicked center line earned, by the Line tool's own rule. */
function clickedAxis(
  state: SketchState,
  from: Point2D,
  to: Point2D,
): SlotSpan["axis"] {
  const [found] = inferredAxisConstraints(
    [{ id: "span", kind: "line", start: from, end: to, construction: false }],
    {
      gridStepMm: state.snapEnabled ? state.snapStepMm : 0,
      toleranceMm: state.aimToleranceMm,
      suppressed: state.snapSuppressed,
    },
  );
  return found?.kind === "horizontal" || found?.kind === "vertical"
    ? found.kind
    : null;
}

/** The span of a center line whose length or angle was typed. */
export function typedSpan(
  from: Point2D,
  to: Point2D,
  values: DrawDimensionValues,
  expressions: DrawDimensionExpressions,
  freehand: boolean,
): SlotSpan {
  // A typed angle says its own direction (`commitDraft`).
  const free = freehand || values.angle !== undefined;
  return { values, expressions, axis: free ? null : exactAxis(from, to) };
}

/** The state after a click of the Slot tool at `point`. */
export function slotStep(
  state: SketchState,
  point: Point2D,
): Partial<SketchState> {
  const { pending, snapAnchors, revision, constraints } = state;
  const result = placePoint("slot", pending, point, state.nextIdIndex);
  const [from, to] = pending;
  if (from === undefined || to === undefined || result.entities.length === 0) {
    const advanced = result.pending.length > pending.length;
    const anchor = advanced ? snapAnchorOf(state.snapCandidate, point) : null;
    const spans = advanced && from !== undefined;
    return {
      pending: result.pending,
      snapAnchors: anchor === null ? snapAnchors : [...snapAnchors, anchor],
      ...(spans
        ? {
            slotSpan: {
              values: {},
              expressions: {},
              axis: clickedAxis(state, from, point),
            },
          }
        : {}),
      drawDimension: null,
      drawDimensionFocus: null,
    };
  }

  const ids = result.entities.map((entity) => entity.id);
  const span = state.slotSpan ?? { values: {}, expressions: {}, axis: null };
  const joins = withGroundedJoins(
    snapAnchors,
    result.entities,
    state.entities,
    constraints,
    state.datumFrameHalfMm,
  );
  // Both centers on drawn points: those already say which way it runs, and the
  // line under them is often horizontal itself.
  const axis = snapAnchors.length < 2 ? span.axis : null;
  const draft = {
    shape: "slot" as const,
    ids,
    from,
    to,
    at: point,
    fields: [
      slotWidthField(slotWidthAt(from, to, point), ids),
      ...drawDimensionFields("slot", from, to, ids),
    ],
    typed: false,
    revision: revision + 1,
  };
  const drawn = {
    entities: joins.entities,
    constraints: [
      ...constraints,
      ...shapeRigidity("slot", ids),
      ...(axis === null ? [] : [{ kind: axis, entity: ids[0] as string }]),
      ...joins.added,
    ],
  };
  const sized = commitDraft(
    draft,
    drawn.entities,
    drawn.constraints,
    state.datumFrameHalfMm,
    span.values,
    span.expressions,
  );
  return {
    ...(sized ?? drawn),
    pending: [],
    snapAnchors: [],
    nextIdIndex: result.nextIdIndex,
    revision: revision + 1,
    // A typed size is the user constraining the sketch.
    ...(sized === null ? {} : { userConstrained: true }),
    hint: axis === null ? null : AXIS_HINT[axis],
    // What was typed already has its dimension; the rest may still get one.
    drawDimension: {
      ...draft,
      fields: draft.fields.filter((f) => span.values[f.key] === undefined),
    },
    drawDimensionFocus: null,
  };
}
