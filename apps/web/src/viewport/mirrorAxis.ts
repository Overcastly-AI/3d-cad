import { datumFrame, pickWithDatums } from "../sketch/datum";
import type { SketchPick } from "../sketch/pick";
import type { Point2D } from "../sketch/plane";
import type { SketchState } from "../sketch/store";

/** Is the sketcher waiting for the mirror's AXIS pick (its second phase)? */
export function awaitingMirrorAxis(state: SketchState): boolean {
  return state.tool === "mirror" && state.mirror?.phase === "axis";
}

/**
 * THE candidate list for the mirror AXIS pick — one function, asked by both the
 * hover handler and the click handler, so the ghost can never promise a
 * reflection the click refuses to make.
 *
 * It includes the sketch's own frame (MIRROR-1). Mirroring a half-profile about
 * the centreline is the textbook symmetric part, and Fusion and Onshape both
 * mirror freely about the origin axes; here the frame was excluded at the pick,
 * so clicking the centreline did nothing and said nothing — a dead end with no
 * exit, and the one axis every sketch is guaranteed to have.
 *
 * `pickWithDatums` is the SAME seam the select tool picks through, taken with
 * no standing selection: drawn geometry wins wherever any is in range, and the
 * frame answers only where nothing drawn does. That ordering is load-bearing
 * rather than incidental — the idiomatic centreline is a construction line the
 * user drew ON an axis, and the axis lying invisibly under it must not steal a
 * click aimed at the line they can see.
 *
 * Only the AXIS phase asks. The TARGETS phase, and every other whole-curve tool
 * (trim/extend/offset/fillet/chamfer), still address drawn geometry only: the
 * frame is not theirs to cut, reflect or fillet.
 */
export function mirrorAxisCandidates(
  state: SketchState,
  at: Point2D,
  toleranceMm: number,
): SketchPick[] {
  return pickWithDatums(
    state.entities,
    at,
    toleranceMm,
    datumFrame(state.datumFrameHalfMm),
  );
}
