/**
 * Sketch tool state machine — pure functions, no three.js, no store.
 *
 * A tool is a short sequence of point placements; `placePoint` advances the
 * sequence and emits finished entities (typed by the generated client — the
 * exact shapes the sketch feature persists, CLAUDE.md DRY rule). Rectangles
 * are sugar: they emit four closed CCW lines, the schema's rectangle form
 * (design doc §6), so the constraint item (#5) can dimension them like any
 * other lines.
 */
import type { components } from "@loft/ts-client/gateway";

import { centerRectFrame, oppositeCorner } from "./centerRect";
import type { Point2D } from "./plane";
import { SLOT_ENTITIES, slotEntities, slotWidthAt } from "./slot";

export type SketchEntity =
  components["schemas"]["SketchParamsV1"]["entities"][number];

export type SketchTool =
  | "select"
  | "point"
  | "line"
  | "rect"
  | "center_rect"
  | "slot"
  | "circle"
  | "arc"
  | "spline"
  | "trim"
  | "extend"
  | "offset"
  | "mirror"
  | "fillet"
  | "chamfer"
  | "project";

/**
 * Keyboard tool switching — case-insensitive at the call site. Draw tools take
 * their initials (L/R/C/A); the "clean-up" modify tools take free home-row
 * keys — every draw-tool AND constraint-verb letter (H/V/D/R/X/C/P/L/T/E/S/O/N,
 * plus G snap / M measure) is already spoken for, so trim/extend/offset claim
 * home-row keys with no mnemonic collision rather than shadow an accelerator.
 * J·K·F sit left-to-right on the home row, mirroring Trim·Extend·Offset in the
 * toolbar; F is the free index-finger key (the offset mnemonic O is taken by
 * concentric). Mirror's mnemonic M is measure's; it claims I instead — a free
 * key whose vertical bar reads as the mirror axis it pivots about. The corner
 * pair extends the row: Chamfer claims B (Bevel — chamfer's own synonym);
 * Fillet has no free initial (F offset, R radius), so it takes U, the free key
 * beside Mirror's I, continuing the modify cluster rightward. Spline takes its
 * own initial S — free as a TOOL key (nothing draws on S), reused as the
 * Symmetric constraint verb only once a selection exists, the same
 * one-keyboard-two-vocabularies split L (line ↔ perpendicular) already leans on.
 * Project takes P on exactly the same terms (SKETCH-PROJECT-EDGES): with
 * nothing selected P arms Project (Fusion's P), and with a selection it stays
 * the Parallel verb.
 *
 * Point has no initial to take: P is Project/Parallel, O concentric, I mirror,
 * N construction, T tangent. Fusion, SolidWorks and Onshape ship Point with no
 * default key at all, so it takes W: the one letter that is not a tool, a
 * constraint verb, a modelling or global key, nor a chord's letter (Y and Z
 * are redo/undo under Ctrl, and Q is what the suites press as "an undeclared
 * key").
 *
 * Slot takes O, the shape of its ends, on Spline's terms: with nothing selected
 * O arms it, and with a selection it stays the Concentric verb.
 */
export const TOOL_SHORTCUTS: Readonly<Record<string, SketchTool>> = {
  l: "line",
  r: "rect",
  c: "circle",
  a: "arc",
  s: "spline",
  j: "trim",
  k: "extend",
  f: "offset",
  i: "mirror",
  u: "fillet",
  b: "chamfer",
  p: "project",
  w: "point",
  o: "slot",
};

/**
 * The tools that PLACE new points, as opposed to addressing geometry that is
 * already drawn (select / trim / extend / offset / mirror / fillet / chamfer,
 * which all pick by raw coordinate). ONE definition of the split: the scene's
 * hover grain and the snap resolver both read it, so "does this tool snap?"
 * and "does this tool hover a whole curve?" can never drift apart.
 */
export function placesPoints(tool: SketchTool): boolean {
  switch (tool) {
    case "point":
    case "line":
    case "rect":
    case "center_rect":
    case "slot":
    case "circle":
    case "arc":
    case "spline":
      return true;
    case "select":
    case "trim":
    case "extend":
    case "offset":
    case "mirror":
    case "fillet":
    case "chamfer":
    case "project":
      return false;
  }
}

/**
 * The tools drawn by PRESS-DRAG-RELEASE as well as click-then-click (FB-15).
 *
 * Founder, 2026-08-01: every tool was click-then-click, and press-drag-release
 * is what a hand trained on any other CAD does first. Both gestures stay: two
 * clicks are better for precision (you can let go, re-aim, zoom, and only then
 * commit the second point) and they are the only sane gesture on touch, where
 * the finger that would drag is also the finger that pans.
 *
 * Only the TWO-point tools qualify. An arc or a slot takes three, so a drag can
 * only ever place two of them and the release would leave the gesture half
 * done; a spline is an open sequence with no release to speak of. Both keep
 * click-then-click alone — no half-drag that ends somewhere the user didn't
 * expect.
 */
export function dragDraws(tool: SketchTool): boolean {
  switch (tool) {
    case "line":
    case "rect":
    case "center_rect":
    case "circle":
      return true;
    default:
      return false;
  }
}

/** Coordinates closer than this (mm) are the same point — degenerate. */
const DEGENERATE_MM = 1e-9;

const same = (a: number, b: number): boolean => Math.abs(a - b) < DEGENERATE_MM;

const distance = (a: Point2D, b: Point2D): number =>
  Math.hypot(b.x - a.x, b.y - a.y);

const entityId = (index: number): string => `e${index}`;

export interface PlacementResult {
  /** Points still awaiting the sequence's next click. */
  pending: Point2D[];
  /** Entities finished by this placement (empty while mid-sequence). */
  entities: SketchEntity[];
  /** Next sketch-local id index after the emitted entities. */
  nextIdIndex: number;
}

const keep = (pending: Point2D[], nextIdIndex: number): PlacementResult => ({
  pending,
  entities: [],
  nextIdIndex,
});

/**
 * Advance `tool`'s placement sequence with a click at `point` (plane mm,
 * already snapped). Degenerate placements (zero length/radius/area) are
 * rejected: the sequence stays where it was, nothing is emitted.
 */
export function placePoint(
  tool: SketchTool,
  pending: Point2D[],
  point: Point2D,
  nextIdIndex: number,
): PlacementResult {
  // The modify tools never PLACE geometry — a click targets an existing curve
  // and the stateless geometry service rewrites (trim/extend) or ADDS (offset)
  // it (handled in the scene), so the placement sequence is a no-op for them
  // (as it is for select).
  switch (tool) {
    case "select":
    case "trim":
    case "extend":
    case "offset":
    case "mirror":
    case "fillet":
    case "chamfer":
    case "project":
      return keep(pending, nextIdIndex);
    case "point":
      // One click, one entity: a point never holds a pending sequence.
      return {
        pending: [],
        entities: [
          {
            id: entityId(nextIdIndex),
            kind: "point",
            position: point,
            construction: false,
          },
        ],
        nextIdIndex: nextIdIndex + 1,
      };
    case "line": {
      const [start] = pending;
      if (start === undefined) return keep([point], nextIdIndex);
      if (distance(start, point) < DEGENERATE_MM) {
        return keep(pending, nextIdIndex);
      }
      return {
        pending: [],
        entities: [
          {
            id: entityId(nextIdIndex),
            kind: "line",
            start,
            end: point,
            construction: false,
          },
        ],
        nextIdIndex: nextIdIndex + 1,
      };
    }
    case "rect": {
      const [corner] = pending;
      if (corner === undefined) return keep([point], nextIdIndex);
      if (same(corner.x, point.x) || same(corner.y, point.y)) {
        return keep(pending, nextIdIndex); // zero width/height
      }
      return {
        pending: [],
        entities: rectangleLines(corner, point, nextIdIndex),
        nextIdIndex: nextIdIndex + 4,
      };
    }
    case "center_rect": {
      const [center] = pending;
      if (center === undefined) return keep([point], nextIdIndex);
      if (same(center.x, point.x) || same(center.y, point.y)) {
        return keep(pending, nextIdIndex); // zero width/height
      }
      return {
        pending: [],
        entities: centerRectangle(center, point, nextIdIndex),
        nextIdIndex: nextIdIndex + 7,
      };
    }
    case "slot": {
      // First center, second center, then a point on the side: the width.
      const [from, to] = pending;
      if (from === undefined) return keep([point], nextIdIndex);
      if (to === undefined) {
        return distance(from, point) < DEGENERATE_MM
          ? keep(pending, nextIdIndex)
          : keep([from, point], nextIdIndex);
      }
      const width = slotWidthAt(from, to, point);
      const entities = slotEntities(from, to, width, (offset) =>
        entityId(nextIdIndex + offset),
      );
      if (entities.length === 0) return keep(pending, nextIdIndex);
      return {
        pending: [],
        entities,
        nextIdIndex: nextIdIndex + SLOT_ENTITIES,
      };
    }
    case "circle": {
      const [center] = pending;
      if (center === undefined) return keep([point], nextIdIndex);
      const radius = distance(center, point);
      if (radius < DEGENERATE_MM) return keep(pending, nextIdIndex);
      return {
        pending: [],
        entities: [
          {
            id: entityId(nextIdIndex),
            kind: "circle",
            center,
            radius,
            construction: false,
          },
        ],
        nextIdIndex: nextIdIndex + 1,
      };
    }
    case "arc": {
      const [center, start] = pending;
      if (center === undefined) return keep([point], nextIdIndex);
      if (start === undefined) {
        if (distance(center, point) < DEGENERATE_MM) {
          return keep(pending, nextIdIndex);
        }
        return keep([center, point], nextIdIndex);
      }
      const end = arcEndPoint(center, start, point);
      if (end === null) return keep(pending, nextIdIndex);
      return {
        pending: [],
        entities: [
          {
            id: entityId(nextIdIndex),
            kind: "arc",
            center,
            start,
            end,
            construction: false,
          },
        ],
        nextIdIndex: nextIdIndex + 1,
      };
    }
    case "spline": {
      // A spline accumulates an OPEN sequence of fit points — unlike the fixed
      // tools it never self-finishes on a click; Enter / double-click commit it
      // (see `finishPlacement`). Reject a click coincident with the last fit
      // point (a double-click's second down-event snaps onto the first).
      const last = pending[pending.length - 1];
      if (last !== undefined && distance(last, point) < DEGENERATE_MM) {
        return keep(pending, nextIdIndex);
      }
      return keep([...pending, point], nextIdIndex);
    }
  }
}

/**
 * Commit an open placement sequence that the fixed tools finish on their own —
 * today only the spline (Enter / double-click). Emits a `SketchSpline` through
 * the placed fit points when at least two are held; otherwise a no-op (the
 * sequence stays pending). v1 splines are free-form fixed geometry: they can be
 * part of a closed extrude/revolve profile but are not constrainable yet.
 */
export function finishPlacement(
  tool: SketchTool,
  pending: Point2D[],
  nextIdIndex: number,
): PlacementResult {
  if (tool === "spline" && pending.length >= 2) {
    return {
      pending: [],
      entities: [
        {
          id: entityId(nextIdIndex),
          kind: "spline",
          points: [...pending],
          construction: false,
        },
      ],
      nextIdIndex: nextIdIndex + 1,
    };
  }
  return keep(pending, nextIdIndex);
}

/**
 * The four corners of the rectangle spanned by two opposite points, CCW from
 * the lower-left. ONE derivation: the entity emitter below and the draw-time
 * resize (`drawDimensions.ts`) both build from it, so a retyped width can never
 * lay its corners out differently from the drag that made them.
 */
export function rectangleCorners(
  a: Point2D,
  b: Point2D,
): [Point2D, Point2D, Point2D, Point2D] {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const y1 = Math.max(a.y, b.y);
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

/** Four CCW closed lines — the schema's rectangle (order: bottom, right, top, left). */
function rectangleLines(
  a: Point2D,
  b: Point2D,
  nextIdIndex: number,
): SketchEntity[] {
  const corners = rectangleCorners(a, b);
  return corners.map((start, i) => ({
    id: entityId(nextIdIndex + i),
    kind: "line" as const,
    start,
    end: corners[(i + 1) % 4] as Point2D,
    construction: false,
  }));
}

/** A centre rectangle: its four sides, then the frame that keeps it centred. */
function centerRectangle(
  center: Point2D,
  corner: Point2D,
  nextIdIndex: number,
): SketchEntity[] {
  const other = oppositeCorner(center, corner);
  return [
    ...rectangleLines(other, corner, nextIdIndex),
    ...centerRectFrame(center, rectangleCorners(other, corner), (offset) =>
      entityId(nextIdIndex + 4 + offset),
    ),
  ];
}

/**
 * Project the cursor direction onto the arc's circle (radius = |start −
 * center|, schema invariant). Null when the direction is degenerate or the
 * arc would have zero sweep.
 */
export function arcEndPoint(
  center: Point2D,
  start: Point2D,
  cursor: Point2D,
): Point2D | null {
  const radius = distance(center, start);
  const dx = cursor.x - center.x;
  const dy = cursor.y - center.y;
  const length = Math.hypot(dx, dy);
  if (radius < DEGENERATE_MM || length < DEGENERATE_MM) return null;
  const end = {
    x: center.x + (dx / length) * radius,
    y: center.y + (dy / length) * radius,
  };
  if (distance(end, start) < DEGENERATE_MM) return null; // zero sweep
  return end;
}

/**
 * Rubber-band geometry for the in-progress placement: entity-shaped values
 * (synthetic ids, never persisted) so the renderer treats previews exactly
 * like committed entities. Empty while nothing is pending.
 */
export function previewEntities(
  tool: SketchTool,
  pending: Point2D[],
  cursor: Point2D,
): SketchEntity[] {
  // No rubber band for the modify tools — aim feedback is the hovered target
  // curve highlight, not a placement preview (same as select).
  switch (tool) {
    case "select":
    case "trim":
    case "extend":
    case "offset":
    case "mirror":
    case "fillet":
    case "chamfer":
    case "project":
    case "point":
      // No rubber band: the snap mark under the cursor is where it lands.
      return [];
    case "line": {
      const [start] = pending;
      if (start === undefined) return [];
      return [
        {
          id: "preview",
          kind: "line",
          start,
          end: cursor,
          construction: false,
        },
      ];
    }
    case "rect": {
      const [corner] = pending;
      if (corner === undefined) return [];
      if (same(corner.x, cursor.x) || same(corner.y, cursor.y)) return [];
      return rectangleLines(corner, cursor, 0).map((entity, i) => ({
        ...entity,
        id: `preview-${i}`,
      }));
    }
    case "center_rect": {
      const [center] = pending;
      if (center === undefined) return [];
      if (same(center.x, cursor.x) || same(center.y, cursor.y)) return [];
      return centerRectangle(center, cursor, 0).map((entity, i) => ({
        ...entity,
        id: `preview-${i}`,
      }));
    }
    case "slot": {
      const [from, to] = pending;
      if (from === undefined) return [];
      const width = to === undefined ? 0 : slotWidthAt(from, to, cursor);
      const slot = slotEntities(
        from,
        to ?? cursor,
        width,
        (offset) => `preview-${offset}`,
      );
      if (slot.length > 0) return slot;
      // No width yet: the center line alone.
      return [
        {
          id: "preview",
          kind: "line",
          start: from,
          end: to ?? cursor,
          construction: true,
        },
      ];
    }
    case "circle": {
      const [center] = pending;
      if (center === undefined) return [];
      const radius = distance(center, cursor);
      if (radius < DEGENERATE_MM) return [];
      return [
        { id: "preview", kind: "circle", center, radius, construction: false },
      ];
    }
    case "arc": {
      const [center, start] = pending;
      if (center === undefined) return [];
      if (start === undefined) {
        // Radius rubber band: a spoke from center to cursor.
        if (distance(center, cursor) < DEGENERATE_MM) return [];
        return [
          {
            id: "preview",
            kind: "line",
            start: center,
            end: cursor,
            construction: false,
          },
        ];
      }
      const end = arcEndPoint(center, start, cursor);
      if (end === null) return [];
      return [
        { id: "preview", kind: "arc", center, start, end, construction: false },
      ];
    }
    case "spline": {
      // Rubber-band the smooth interpolant through the placed fit points plus
      // the live cursor — the renderer samples it exactly like a committed
      // spline, so the preview reads as the curve it will become.
      if (pending.length === 0) return [];
      const last = pending[pending.length - 1] as Point2D;
      const points =
        distance(last, cursor) < DEGENERATE_MM ? pending : [...pending, cursor];
      if (points.length < 2) return [];
      return [{ id: "preview", kind: "spline", points, construction: false }];
    }
  }
}

/**
 * What Escape does next, given the drawing state (cascade, most-local first).
 *
 * `"exit"` leaves the sketch and is reachable ONLY when there is no work to
 * lose (see `escapeAction`); `"none"` is the resting answer — Escape unwinds,
 * it never commits.
 */
export type EscapeAction =
  | "close-editor"
  | "cancel-placement"
  | "reset-tool"
  | "clear-selection"
  | "exit"
  | "none";

/**
 * The Escape cascade: close the editor, cancel the placement, drop the tool,
 * clear the selection — most-local first, each rung undoing exactly one thing.
 *
 * THE LAST RUNG IS NOT "FINISH THE SKETCH" (FB-13, founder session 2026-08-01).
 * It used to be: at rest `escapeAction` returned `"exit"` and `PartPage` routed
 * that to `finishSketch()`, so the reflex after a click that appeared to do
 * nothing — tap Escape, start over — persisted and CLOSED the sketch. Escape is
 * a cancel key in every tool a working engineer comes from (Fusion, SolidWorks,
 * Onshape, Plasticity): it backs out of the active thing and, with nothing
 * active, does nothing. It is never the key that commits.
 *
 * So at rest Escape answers `"none"` — with ONE exception, `unstarted`: the
 * plane-pick step, or a draw session that holds no entities and no constraints.
 * There the sketch itself IS the most local thing and backing out of it
 * destroys nothing, so Escape still gets you out of a sketch you opened by
 * mistake (keyboard-first; the strip's Exit chip is the pointer path). A sketch
 * with work in it is finished from the Finish/Save chip, deliberately.
 */
export function escapeAction(
  tool: SketchTool,
  pendingCount: number,
  hasSelection = false,
  editorOpen = false,
  unstarted = false,
): EscapeAction {
  if (editorOpen) return "close-editor";
  if (pendingCount > 0) return "cancel-placement";
  if (tool !== "select") return "reset-tool";
  if (hasSelection) return "clear-selection";
  if (unstarted) return "exit";
  return "none";
}

/**
 * The first sketch-local id index free above a loaded entity set. Ids are minted
 * `e1`, `e2`, … (`tools.entityId`), so a re-opened sketch has to resume ABOVE
 * the highest one it loaded: resuming at 1 — what a fresh session gives a
 * brand-new sketch — would mint `e1` a second time, and every id-keyed consumer
 * (constraint refs, `adoptSolved`'s solved-by-id map, picks, the solver's own
 * entity table) would then address two entities at once.
 *
 * Anything that is not `e<digits>` is ignored rather than guessed at: the index
 * only has to be free, and a foreign id shape contributes no claim on one.
 */
export const nextIdIndexAfter = (entities: readonly SketchEntity[]): number => {
  let highest = 0;
  for (const entity of entities) {
    const match = /^e(\d+)$/.exec(entity.id);
    if (match === null) continue;
    highest = Math.max(highest, Number(match[1]));
  }
  return highest + 1;
};
