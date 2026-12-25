/**
 * WHAT A RIGHT-CLICK IN A SKETCH IS ABOUT. Rule 1 of right-click.md: the thing
 * under the pointer, or, when that thing is part of the selection, the whole
 * selection. From the keyboard there is no pointer, so it is the selection.
 */
import { datumFrame, datumPickCandidates, withoutDatums } from "./datum";
import { pickAnchor, pickCandidates, type SketchPick, samePick } from "./pick";
import type { Point2D } from "./plane";
import type { SketchState } from "./store";

export type SketchSubject =
  | { kind: "picks"; picks: SketchPick[]; at: Point2D | null }
  | { kind: "constraint"; index: number }
  | { kind: "empty" };

/** What was asked: a constraint's mark, a place on the plane, or a key. */
export type SketchAsk =
  | { from: "mark"; index: number }
  | { from: "pointer"; point: Point2D; toleranceMm: number }
  | { from: "keyboard" };

/** Distances this close, as a part of the pick tolerance (8 px), are equal. */
const SAME_PLACE = 0.01;

type SubjectState = Pick<
  SketchState,
  | "entities"
  | "constraints"
  | "selection"
  | "selectedConstraint"
  | "datumFrameHalfMm"
>;

export function sketchSubject(
  ask: SketchAsk,
  state: SubjectState,
): SketchSubject {
  const { selection, selectedConstraint } = state;
  if (ask.from === "mark") {
    return state.constraints[ask.index] === undefined
      ? { kind: "empty" }
      : { kind: "constraint", index: ask.index };
  }
  if (ask.from === "keyboard") {
    if (selectedConstraint !== null) {
      return { kind: "constraint", index: selectedConstraint };
    }
    return selection.length === 0
      ? { kind: "empty" }
      : { kind: "picks", picks: [...selection], at: null };
  }
  const { point, toleranceMm } = ask;
  const drawn = pickCandidates(
    withoutDatums(state.entities),
    point,
    toleranceMm,
  );
  // The nearest thing, as a left click there takes it. Something selected that
  // is merely close by does not count, or Delete would remove the wrong line.
  const nearest =
    drawn[0] ??
    datumPickCandidates(
      point,
      toleranceMm,
      datumFrame(state.datumFrameHalfMm),
    )[0];
  const awayBy = (pick: SketchPick): number => {
    const at = pickAnchor(pick, state.entities, point);
    return at === null ? Infinity : Math.hypot(at.x - point.x, at.y - point.y);
  };
  // Things on top of each other are equally near, and clicking again walks
  // through them, so the one the user stopped at is the one meant.
  const isNearest = (pick: SketchPick): boolean =>
    nearest !== undefined &&
    (samePick(pick, nearest) ||
      (drawn.some((other) => samePick(pick, other)) &&
        pick.kind === nearest.kind &&
        awayBy(pick) - awayBy(nearest) <= toleranceMm * SAME_PLACE));
  if (selection.some(isNearest)) {
    return { kind: "picks", picks: [...selection], at: point };
  }
  // The origin and the axes run across the whole view, so a right-click that
  // meets only them is on empty space; they count once they are selected.
  const [first] = drawn;
  return first === undefined
    ? { kind: "empty" }
    : { kind: "picks", picks: [first], at: point };
}
