/**
 * DIMENSION WHILE YOU DRAW (FB-16) — pure logic, no store, no three.js.
 *
 * Founder, 2026-08-01: *"usually dimensions are applied automatically with text
 * boxes."* In Fusion / SolidWorks / Onshape the size of a shape is typed AS it
 * is made: drag a rectangle, its width and height appear as cells at the
 * corner, Tab walks them, Enter commits. You almost never go back afterwards
 * and dimension what you drew — which is why the founder's very FIRST report
 * ("dimensions are not working when I click a line to [assign] height") read as
 * broken: select-then-D is the FALLBACK path, and we shipped only the fallback.
 *
 * This module owns the three pure questions that path asks:
 *   1. which cells does a gesture offer  ({@link drawDimensionFields});
 *   2. what geometry does a typed value produce ({@link resizeDrawn});
 *   3. which constraints record it       ({@link drawDimensionConstraints}).
 *
 * WHY THE GEOMETRY IS REWRITTEN AND *THEN* CONSTRAINED, rather than left for
 * the solver to move: typing 50 into a rectangle drawn at 43 must produce a
 * 50 mm rectangle with the corner you started from where you put it. Handing
 * the solver an unsatisfied distance instead makes IT choose which end moves —
 * a choice it makes on numerics, not intent, and one that lands somewhere new
 * every time. So the value is applied to the geometry immediately (instant,
 * deterministic, correct with no round-trip) and the driving constraint records
 * it; the next solve then CONFIRMS rather than decides.
 *
 * WHY A RECTANGLE GETS ITS RIGIDITY CONSTRAINTS: `tools.ts` emits a rectangle
 * as four independent lines with no constraints tying them, so a bare
 * `distance` on one edge stretches THAT LINE ALONE and tears the rectangle open
 * at the next solve — the profile then fails to close and the extrude dies. A
 * rectangle therefore carries the four corner coincidences and the two
 * horizontal / two vertical constraints that make it a rectangle
 * (16 DOF − 12 = 4: x, y, w, h — no redundancy, and two dimensions leave it
 * free to translate, as an unanchored sketch should be).
 *
 * RECT-1, 2026-08-16 — WHERE they are authored moved, and the original choice
 * is worth recording because it was deliberate and wrong. They used to ride
 * with the first TYPED dimension, on the reasoning that "a shape nobody
 * dimensioned still solves exactly as it did before this landed" — i.e.
 * touching the undimensioned case was treated as the risk. It is the opposite.
 * An undimensioned rectangle is the ORDINARY case, and leaving it bare means
 * the most common closed-profile gesture in CAD produces four numerically
 * coincident but topologically disconnected lines: dimension any one edge
 * later and the other three stay put, so it tears at the corners on the first
 * re-drive. Worse, this was invisible until DIM-1 (`a810524`) — draw-time
 * keystrokes were not registering at all, so essentially every rectangle drawn
 * against this build took the untyped path.
 *
 * So rigidity is now authored at PLACEMENT ({@link shapeRigidity}, called from
 * the store's `placeAt`), where it belongs: a rectangle is a closed,
 * axis-aligned profile the moment it is drawn, which is what the word means.
 * {@link drawDimensionConstraints} therefore no longer emits it — authoring it
 * in both places would double every equation and report a rectangle the user
 * merely dimensioned as OVER-CONSTRAINED, which is a worse failure than the
 * one being fixed. One author, one place; the typed path adds only dimensions.
 */
import { centerRectTies, DIAGONALS, oppositeCorner } from "./centerRect";
import type { Point2D } from "./plane";
import { SLOT, slotEntities, slotTies, slotWidthAt } from "./slot";
import { rectangleCorners, type SketchEntity, type SketchTool } from "./tools";
import type { SketchConstraint } from "./constraints";
import { DATUM_X_AXIS_ID } from "./datum";

/** The shapes whose size is offered at draw time. */
export type DrawShape = "rect" | "center_rect" | "slot" | "line" | "circle";

/** Which measurement a cell drives. */
export type DrawDimensionKey =
  "width" | "height" | "length" | "diameter" | "angle";

/**
 * What a line's ANGLE cell is measured from (SKETCH-LINE-ANGLE), as Fusion's
 * Line does: the sketch X axis, or, for a segment that continues a chain, the
 * segment before it. The dimension it becomes is an ordinary `angle` between
 * that line and the new one, so `direction` follows `AngleConstraint`'s
 * convention: the reference line's direction taken AWAY from the corner the
 * two share (the X axis, which shares none, runs -X to +X).
 */
export interface AngleReference {
  /** The line the angle is measured from: `x-axis`, or the previous segment. */
  entity: string;
  /** Its direction away from the shared corner (need not be unit length). */
  direction: Point2D;
}

/** A line with no segment before it measures its angle from the X axis. */
export const X_AXIS_REFERENCE: AngleReference = {
  entity: DATUM_X_AXIS_ID,
  direction: { x: 1, y: 0 },
};

/**
 * The tools that offer draw-time dimensions. Arc and spline are deliberately
 * absent: an arc is three points (its size is not settled until the last one,
 * so a cell would keep changing what it means mid-gesture) and a spline has no
 * single scalar size at all. Both keep the select-then-D fallback.
 */
export function drawShapeOf(tool: SketchTool): DrawShape | null {
  switch (tool) {
    case "rect":
      return "rect";
    case "center_rect":
      return "center_rect";
    case "slot":
      return "slot";
    case "line":
      return "line";
    case "circle":
      return "circle";
    default:
      return null;
  }
}

export interface DrawDimensionField {
  key: DrawDimensionKey;
  /** Terse drafting label on the cell — W / H / L / Ø / ∠. */
  label: string;
  /** Spoken name, for the accessible label. */
  name: string;
  /**
   * The as-drawn value the cell shows until something is typed, in the cell's
   * own unit: mm, or DEGREES for the angle.
   */
  measured: number;
  /**
   * The entity this cell dimensions, or null while the shape is still being
   * dragged (nothing has an id until the gesture commits).
   */
  entity: string | null;
  kind: "distance" | "diameter" | "angle" | "gap";
  /** A `gap` cell's other line: it measures from there to `entity`. */
  across?: string;
  /** The angle cell's reference line; absent on every other cell. */
  reference?: AngleReference;
}

const distance = (a: Point2D, b: Point2D): number =>
  Math.hypot(b.x - a.x, b.y - a.y);

/**
 * The unsigned angle (degrees, [0, 180]) from `reference` to the line `from`
 * -> `to`: the number `AngleConstraint` holds for that pair, so the cell shows
 * what the solver will report back. 0 for a zero-length line.
 */
export function lineAngleDeg(
  reference: Point2D,
  from: Point2D,
  to: Point2D,
): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const scale = Math.hypot(reference.x, reference.y) * Math.hypot(dx, dy);
  if (scale === 0) return 0;
  const cos = (reference.x * dx + reference.y * dy) / scale;
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

/**
 * The cells a gesture from `from` to `to` offers. `ids` are the entity ids the
 * placement emitted, in emission order (rectangle: bottom, right, top, left) —
 * pass none while the shape is still being drawn.
 *
 * A rectangle's WIDTH is the bottom edge and its HEIGHT the right edge: the two
 * adjacent edges of the corner the drag ends on, so the pair the user is
 * looking at is the pair they can type into.
 *
 * A circle is sized by its DIAMETER (QA-CIRCLE-DIAMETER-BOX): Fusion's
 * centre-diameter circle asks for one, and a hole is called out by one.
 */
export function drawDimensionFields(
  shape: DrawShape,
  from: Point2D,
  to: Point2D,
  ids: readonly string[] = [],
  reference: AngleReference = X_AXIS_REFERENCE,
): DrawDimensionField[] {
  switch (shape) {
    case "rect":
    case "center_rect": {
      // From the centre the gesture spans half of each size.
      const spans = shape === "rect" ? 1 : 2;
      return [
        {
          key: "width",
          label: "W",
          name: "Width",
          measured: spans * Math.abs(to.x - from.x),
          entity: ids[0] ?? null,
          kind: "distance",
        },
        {
          key: "height",
          label: "H",
          name: "Height",
          measured: spans * Math.abs(to.y - from.y),
          entity: ids[1] ?? null,
          kind: "distance",
        },
      ];
    }
    // A slot's center line is typed as a line is, and then its width
    // ({@link slotWidthField}).
    case "slot":
    case "line":
      return [
        {
          key: "length",
          label: "L",
          name: shape === "slot" ? "Center distance" : "Length",
          measured: distance(from, to),
          entity: ids[0] ?? null,
          kind: "distance",
        },
        {
          key: "angle",
          label: "∠",
          name: "Angle",
          measured: lineAngleDeg(reference.direction, from, to),
          entity: ids[0] ?? null,
          kind: "angle",
          reference,
        },
      ];
    case "circle":
      return [
        {
          key: "diameter",
          label: "Ø",
          name: "Diameter",
          measured: 2 * distance(from, to),
          entity: ids[0] ?? null,
          kind: "diameter",
        },
      ];
  }
}

/** A slot's width cell: from one side to the other, once they are drawn. */
export function slotWidthField(
  measured: number,
  ids: readonly string[] = [],
): DrawDimensionField {
  const across = ids[SLOT.left];
  return {
    key: "width",
    label: "W",
    name: "Width",
    measured,
    entity: ids[SLOT.right] ?? null,
    kind: "gap",
    ...(across === undefined ? {} : { across }),
  };
}

/** The rubber band's size box: what it reads, and the two points it is of. */
export interface LiveSize {
  from: Point2D;
  to: Point2D;
  fields: DrawDimensionField[];
}

/**
 * The size box of the gesture in hand, or null where the next point is not a
 * size. Every shape has one, after its first point; a slot has two, its center
 * line's and then its width's, which hangs clear of the center line.
 */
export function liveSize(
  tool: SketchTool,
  pending: readonly Point2D[],
  cursor: Point2D | null,
  reference: AngleReference = X_AXIS_REFERENCE,
): LiveSize | null {
  const shape = drawShapeOf(tool);
  const [from, second] = pending;
  if (shape === null || from === undefined) return null;
  if (second === undefined) {
    const to = cursor ?? from;
    return {
      from,
      to,
      fields: drawDimensionFields(shape, from, to, [], reference),
    };
  }
  if (shape !== "slot") return null;
  const to = cursor ?? second;
  const width = slotWidthAt(from, second, to);
  return {
    from: { x: (from.x + second.x) / 2, y: (from.y + second.y) / 2 },
    to,
    fields: [slotWidthField(width)],
  };
}

/**
 * Typed values, keyed by cell: mm, or degrees for the angle. Absent/undefined
 * = "leave as drawn".
 */
export type DrawDimensionValues = Partial<Record<DrawDimensionKey, number>>;

/**
 * The formula a typed value came from (`W`, `W/2`), keyed by cell: it rides
 * on the dimension as its `expression`, so the shape follows the parameter.
 */
export type DrawDimensionExpressions = Partial<
  Record<DrawDimensionKey, string>
>;

/** Signed unit step: keeps the drag's direction when a magnitude is retyped. */
const sign = (delta: number): number => (delta < 0 ? -1 : 1);

/** `length` along the ray from `from` through `to`; +x when they coincide. */
function along(from: Point2D, to: Point2D, length: number): Point2D {
  const drawn = distance(from, to);
  if (drawn === 0) return { x: from.x + length, y: from.y };
  return {
    x: from.x + ((to.x - from.x) / drawn) * length,
    y: from.y + ((to.y - from.y) / drawn) * length,
  };
}

/**
 * A line's end at `length` from `from`, turned `angleDeg` off `reference` on
 * the side the line was DRAWN (the side the solver keeps, `AngleConstraint`),
 * so 73 typed into a line drawn below the axis keeps it below. A line drawn
 * exactly along the reference turns counter-clockwise.
 */
function turnedFrom(
  from: Point2D,
  to: Point2D,
  reference: Point2D,
  angleDeg: number,
  length: number,
): Point2D {
  const scale = Math.hypot(reference.x, reference.y);
  const rx = scale === 0 ? 1 : reference.x / scale;
  const ry = scale === 0 ? 0 : reference.y / scale;
  const cross = rx * (to.y - from.y) - ry * (to.x - from.x);
  const theta = ((cross < 0 ? -1 : 1) * angleDeg * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  return {
    x: from.x + (rx * cos - ry * sin) * length,
    y: from.y + (rx * sin + ry * cos) * length,
  };
}

/**
 * The second gesture point, moved so the typed values hold. The FIRST point
 * never moves — it is where the user chose to start, and every other CAD keeps
 * it put while the size is retyped. A typed angle turns a line about it,
 * measured from `reference` (the angle cell's).
 */
export function resizedTo(
  shape: DrawShape,
  from: Point2D,
  to: Point2D,
  values: DrawDimensionValues,
  reference: AngleReference = X_AXIS_REFERENCE,
): Point2D {
  switch (shape) {
    case "rect":
    case "center_rect": {
      const spans = shape === "rect" ? 1 : 2;
      const across = (typed: number | undefined, drawn: number) =>
        typed === undefined ? drawn : sign(drawn) * (typed / spans);
      return {
        x: from.x + across(values.width, to.x - from.x),
        y: from.y + across(values.height, to.y - from.y),
      };
    }
    case "slot":
    case "line":
      if (values.angle !== undefined) {
        return turnedFrom(
          from,
          to,
          reference.direction,
          values.angle,
          values.length ?? distance(from, to),
        );
      }
      return values.length === undefined ? to : along(from, to, values.length);
    case "circle":
      return values.diameter === undefined
        ? to
        : along(from, to, values.diameter / 2);
  }
}

/**
 * Rewrite the drafted entities to the typed size, in place in the entity list
 * (ids preserved, so every constraint already bound to them survives). Entities
 * the draft does not name are returned untouched, and an id the list no longer
 * holds is skipped rather than resurrected.
 */
export function resizeDrawn(
  shape: DrawShape,
  ids: readonly string[],
  from: Point2D,
  to: Point2D,
  entities: readonly SketchEntity[],
  values: DrawDimensionValues,
  reference: AngleReference = X_AXIS_REFERENCE,
): SketchEntity[] {
  const end = resizedTo(shape, from, to, values, reference);
  const patch = new Map<string, (entity: SketchEntity) => SketchEntity>();
  switch (shape) {
    case "rect":
    case "center_rect": {
      const corners = rectangleCorners(
        shape === "rect" ? from : oppositeCorner(from, end),
        end,
      );
      ids.slice(0, 4).forEach((id, i) => {
        const start = corners[i] as Point2D;
        const finish = corners[(i + 1) % 4] as Point2D;
        patch.set(id, (entity) =>
          entity.kind === "line" ? { ...entity, start, end: finish } : entity,
        );
      });
      // A centre rectangle's diagonals, then its centre, which stays put.
      ids.slice(4, 6).forEach((id, i) => {
        const [a, b] = DIAGONALS[i] as (typeof DIAGONALS)[number];
        patch.set(id, (entity) =>
          entity.kind === "line"
            ? { ...entity, start: corners[a], end: corners[b] }
            : entity,
        );
      });
      break;
    }
    case "slot": {
      // The width as typed, or as it stands: an end arc is half of it.
      const arc = entities.find((entity) => entity.id === ids[SLOT.far]);
      const drawn =
        arc?.kind === "arc" ? 2 * distance(arc.center, arc.start) : 0;
      const width = values.width ?? drawn;
      for (const next of slotEntities(from, end, width, (i) => ids[i] ?? "")) {
        // (Spread over the old one, which may have been made construction.)
        patch.set(
          next.id,
          (entity) =>
            ({
              ...entity,
              ...next,
              construction: entity.construction,
            }) as SketchEntity,
        );
      }
      break;
    }
    case "line": {
      const id = ids[0];
      if (id !== undefined) {
        patch.set(id, (entity) =>
          entity.kind === "line" ? { ...entity, end } : entity,
        );
      }
      break;
    }
    case "circle": {
      const id = ids[0];
      if (id !== undefined) {
        patch.set(id, (entity) =>
          entity.kind === "circle"
            ? { ...entity, radius: distance(from, end) }
            : entity,
        );
      }
      break;
    }
  }
  return entities.map((entity) => patch.get(entity.id)?.(entity) ?? entity);
}

/**
 * The rigidity set a freshly-placed shape carries — the constraints that make
 * it the shape the user asked for rather than a coincidence of coordinates.
 * Called from the store's `placeAt` at the moment of the draw; see the module
 * note (RECT-1) for why this is not deferred to the first typed dimension.
 *
 * A circle needs nothing: `tools.ts` emits it as a single entity, so there is
 * no topology to hold together.
 */
export function shapeRigidity(
  shape: DrawShape,
  ids: readonly string[],
): SketchConstraint[] {
  switch (shape) {
    case "rect":
      return rectangleRigidity(ids);
    case "center_rect":
      return [...rectangleRigidity(ids), ...centerRectTies(ids)];
    case "slot":
      return slotTies(ids);
    default:
      return [];
  }
}

/**
 * The rectangle's rigidity set: four corner coincidences plus horizontal on the
 * bottom/top and vertical on the left/right edges.
 */
function rectangleRigidity(ids: readonly string[]): SketchConstraint[] {
  const [bottom, right, top, left] = ids;
  if (
    bottom === undefined ||
    right === undefined ||
    top === undefined ||
    left === undefined
  ) {
    return [];
  }
  const loop = [bottom, right, top, left];
  const constraints: SketchConstraint[] = loop.map((id, i) => ({
    kind: "coincident",
    a: { entity: id, point: "end" },
    b: { entity: loop[(i + 1) % 4] as string, point: "start" },
  }));
  constraints.push(
    { kind: "horizontal", entity: bottom },
    { kind: "horizontal", entity: top },
    { kind: "vertical", entity: right },
    { kind: "vertical", entity: left },
  );
  return constraints;
}

/**
 * One driving dimension per typed cell, and nothing else. Returns nothing when
 * nothing was typed. A cell typed as a formula carries it as the dimension's
 * `expression`, as the dimension box does (PART-PARAMETERS step 8): the value
 * is what it resolves to now, the formula is what drives it from then on.
 *
 * The shape's rigidity set is NOT here: it is authored at placement by
 * {@link shapeRigidity}, so by the time this runs the rectangle is already a
 * rectangle. Emitting it again would duplicate all twelve equations and turn an
 * ordinary draw-then-dimension into an OVER-CONSTRAINED report — see the module
 * note (RECT-1). `shape` is kept in the signature because the caller's draft is
 * keyed by it and a future shape may need per-shape dimension handling.
 */
export function drawDimensionConstraints(
  _shape: DrawShape,
  _ids: readonly string[],
  fields: readonly DrawDimensionField[],
  values: DrawDimensionValues,
  expressions: DrawDimensionExpressions = {},
): SketchConstraint[] {
  const typed = fields.filter(
    (field) => field.entity !== null && values[field.key] !== undefined,
  );
  if (typed.length === 0) return [];
  const constraints: SketchConstraint[] = [];
  for (const field of typed) {
    const expression = expressions[field.key];
    const formula = expression === undefined ? {} : { expression };
    if (field.kind === "angle") {
      // SKETCH-LINE-ANGLE: an ordinary angle dimension between the reference
      // line (the X axis or the previous segment) and this one, so the solver
      // holds it and editing its number turns the line.
      constraints.push({
        kind: "angle",
        a: (field.reference ?? X_AXIS_REFERENCE).entity,
        b: field.entity as string,
        value_deg: values[field.key] as number,
        ...formula,
      });
      continue;
    }
    if (field.kind === "gap") {
      // Two parallel sides, measured as Fusion and SolidWorks do: from an end
      // of one to the other.
      constraints.push({
        kind: "point_line_distance",
        point: { entity: field.across as string, point: "start" },
        line: field.entity as string,
        value_mm: values[field.key] as number,
        ...formula,
      });
      continue;
    }
    constraints.push({
      kind: field.kind,
      entity: field.entity as string,
      value_mm: values[field.key] as number,
      ...formula,
    });
  }
  return constraints;
}

/**
 * What a commit of a draft's cells authors: the values worth applying (only
 * positive, finite values (an angle below 180°) for cells this draft actually offers; a cell left
 * alone is not a dimension, it is a decision to leave it free) and the
 * dimensions that record them.
 */
export function sizeDraft(
  draft: {
    shape: DrawShape;
    ids: readonly string[];
    fields: readonly DrawDimensionField[];
  },
  values: DrawDimensionValues,
  expressions: DrawDimensionExpressions = {},
): { typed: DrawDimensionValues; added: SketchConstraint[] } {
  const typed: DrawDimensionValues = {};
  for (const field of draft.fields) {
    const value = values[field.key];
    if (value === undefined || !Number.isFinite(value)) continue;
    if (!(value > 0) && !(field.kind === "angle" && value === 0)) continue;
    // An angle is a direction from 0 to 180 (`resolveAngleEntry`); the ends
    // become Horizontal / Vertical in `commitDraft`, not an angle dimension.
    if (field.kind === "angle" && !(value <= 180)) continue;
    typed[field.key] = value;
  }
  const { shape, ids, fields } = draft;
  // 0° and 180° are directions, not dimensions `AngleConstraint` can hold:
  // they are `typed` (the line turns to them) and `commitDraft` records them
  // as Horizontal / Vertical where they land on an axis.
  const added = drawDimensionConstraints(
    shape,
    ids,
    fields,
    typed,
    expressions,
  ).filter((c) => c.kind !== "angle" || (c.value_deg > 0 && c.value_deg < 180));
  return { typed, added };
}

/**
 * Witness geometry for the dimension a cell is driving — the drafting callout
 * drawn in the scene while that cell has focus, so "which edge is this number"
 * is never a guess. Extension lines at each end plus the dimension line between
 * them, offset AWAY from the shape's centre; a radius is its own spoke.
 * Returns plane-mm segment pairs.
 */
export function dimensionWitness(
  a: Point2D,
  b: Point2D,
  awayFrom: Point2D,
  offsetMm: number,
): Array<[Point2D, Point2D]> {
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  let ox = mid.x - awayFrom.x;
  let oy = mid.y - awayFrom.y;
  const length = Math.hypot(ox, oy);
  if (length < 1e-9) {
    // Degenerate (the segment runs through the centre): fall back to the
    // segment's own left normal so a witness line still appears.
    ox = -(b.y - a.y);
    oy = b.x - a.x;
    const fallback = Math.hypot(ox, oy);
    if (fallback < 1e-9) return [];
    ox = (ox / fallback) * offsetMm;
    oy = (oy / fallback) * offsetMm;
  } else {
    ox = (ox / length) * offsetMm;
    oy = (oy / length) * offsetMm;
  }
  const a2 = { x: a.x + ox, y: a.y + oy };
  const b2 = { x: b.x + ox, y: b.y + oy };
  return [
    [a, a2],
    [b, b2],
    [a2, b2],
  ];
}

/** How far the reference ray runs past the arc, as a multiple of its radius. */
const REFERENCE_OVERRUN = 1.5;

/** Chords per angle-witness arc: smooth at callout size, cheap to rebuild. */
const ARC_CHORDS = 24;

/**
 * Witness geometry for a line's ANGLE cell (SKETCH-LINE-ANGLE): the reference
 * ray from the line's start (along the X axis, or back along the previous
 * segment), a little past the arc, and the arc between it and the line at
 * `maxRadiusMm`, or 0.4 of a shorter line: the angle callout a drawing shows.
 * Returns plane-mm segment pairs; nothing for a zero-length line.
 */
export function angleWitness(
  from: Point2D,
  to: Point2D,
  reference: Point2D,
  maxRadiusMm = Infinity,
): Array<[Point2D, Point2D]> {
  const length = distance(from, to);
  const scale = Math.hypot(reference.x, reference.y);
  if (length === 0 || scale === 0) return [];
  const start = Math.atan2(reference.y, reference.x);
  const cross = reference.x * (to.y - from.y) - reference.y * (to.x - from.x);
  const sweep =
    ((cross < 0 ? -1 : 1) * lineAngleDeg(reference, from, to) * Math.PI) / 180;
  const at = (theta: number, r: number): Point2D => ({
    x: from.x + Math.cos(theta) * r,
    y: from.y + Math.sin(theta) * r,
  });
  const radius = Math.min(length * 0.4, maxRadiusMm);
  const segments: Array<[Point2D, Point2D]> = [
    [from, at(start, radius * REFERENCE_OVERRUN)],
  ];
  for (let i = 0; i < ARC_CHORDS; i += 1) {
    segments.push([
      at(start + (sweep * i) / ARC_CHORDS, radius),
      at(start + (sweep * (i + 1)) / ARC_CHORDS, radius),
    ]);
  }
  return segments;
}
