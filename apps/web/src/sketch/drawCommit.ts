/**
 * What applying a drawn shape's typed cells does to the sketch (FB-16,
 * SKETCH-LINE-ANGLE): pure, no store. Split out of `store.ts`
 * (FILE-SIZE-RATCHET) when the line's box gained its angle cell.
 */
import { constraintEntityRefs, type SketchConstraint } from "./constraints";
import { datumFrame, groundDatums } from "./datum";
import {
  drawDimensionFields,
  resizeDrawn,
  type AngleReference,
  sizeDraft,
  type DrawDimensionExpressions,
  type DrawDimensionField,
  type DrawDimensionValues,
  type DrawShape,
} from "./drawDimensions";
import type { Point2D } from "./plane";
import type { SketchEntity } from "./tools";

/**
 * The size cells a just-placed shape offers (FB-16), keyed by the entities
 * the placement emitted; `reference` is the line's angle reference.
 */
export function placedDraft(
  shape: DrawShape,
  from: Point2D,
  to: Point2D,
  emitted: readonly SketchEntity[],
  reference: AngleReference,
) {
  const ids = emitted.map((entity) => entity.id);
  const fields = drawDimensionFields(shape, from, to, ids, reference);
  return { shape, ids, from, to, fields, typed: false };
}

export interface CommittedDraft {
  entities: SketchEntity[];
  constraints: SketchConstraint[];
}

/**
 * The sketch after a draft's typed values apply, or null when nothing typed
 * is worth a dimension. The shape is resized (a typed angle turns a line
 * about its start), and one driving dimension per typed cell is added.
 *
 * A typed angle replaces the Horizontal / Vertical the draw inferred on that
 * line (SNAP-5), as Fusion's does: the user has said what the direction is,
 * and keeping both over-constrains it. An angle to the X axis grounds the
 * axis (the same call a picked axis makes), so the solver has a fixed line to
 * measure it from.
 *
 * EXCEPT WHEN THE TYPED DIRECTION IS AN AXIS (BENCH-12 shaft note 2). A line
 * typed at 0° or 90° to the X axis, or at 90° to a horizontal segment it
 * continues, gets Horizontal / Vertical instead of the angle, as SolidWorks
 * and Fusion infer on a line typed along an axis: the relation the drawing
 * means, the glyph the user expects, and no datum grounded to hold it.
 */
export function commitDraft(
  draft: {
    shape: DrawShape;
    ids: readonly string[];
    from: Point2D;
    to: Point2D;
    fields: readonly DrawDimensionField[];
  },
  entities: readonly SketchEntity[],
  constraints: readonly SketchConstraint[],
  frameHalfMm: number,
  values: DrawDimensionValues,
  expressions?: DrawDimensionExpressions,
): CommittedDraft | null {
  const { shape, ids, from, to } = draft;
  const sized = sizeDraft(draft, values, expressions);
  const { typed } = sized;
  let { added } = sized;
  if (Object.keys(typed).length === 0) return null;
  const reference = draft.fields.find((f) => f.reference !== undefined);
  const resized = resizeDrawn(
    shape,
    ids,
    from,
    to,
    entities,
    typed,
    reference?.reference,
  );
  if (typed.angle !== undefined) {
    const line = resized.find((entity) => entity.id === ids[0]);
    const axis = line?.kind === "line" ? exactAxis(line.start, line.end) : null;
    // (An angle of 0° or 180° that lands off an axis, against a slanted
    // segment, has no dimension that can hold it: `sizeDraft` left it out, so
    // the line is placed where it was typed and its direction stays free.)
    if (axis !== null && line !== undefined) {
      added = [
        ...added.filter((constraint) => constraint.kind !== "angle"),
        { kind: axis, entity: line.id },
      ];
    }
  }
  const kept =
    typed.angle === undefined
      ? constraints
      : constraints.filter(
          (c) =>
            !(
              (c.kind === "horizontal" || c.kind === "vertical") &&
              ids.includes(c.entity)
            ),
        );
  const grounded = groundDatums(
    resized,
    added.flatMap(constraintEntityRefs),
    datumFrame(frameHalfMm),
  );
  return {
    entities: grounded.entities,
    constraints: [...kept, ...added, ...grounded.constraints],
  };
}

/**
 * Horizontal or vertical when a typed segment lies EXACTLY along an axis (to
 * the trigonometry's last bits: `cos 90°` is 6e-17, not 0), else null. Not
 * the draw-time inference's 3° tolerance: a typed number is the intent, and
 * 89.9 typed means 89.9.
 */
export function exactAxis(
  start: Point2D,
  end: Point2D,
): "horizontal" | "vertical" | null {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return null;
  if (Math.abs(dy) <= length * 1e-9) return "horizontal";
  if (Math.abs(dx) <= length * 1e-9) return "vertical";
  return null;
}
