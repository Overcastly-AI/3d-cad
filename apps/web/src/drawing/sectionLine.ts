/**
 * The section-line tool's geometry (benchmark 2026-12 item 9): draw a cutting
 * line on a laid-out parent view and turn it into a `SectionCutLine`.
 *
 * The SolidWorks / Onshape gesture: pick the Section tool, click a point on a
 * front / top / right view, move to set the direction (the line squares itself
 * to horizontal or vertical) and click again. A first click on a hole's centre
 * mark snaps the line through that hole's centre and stores the rim as
 * `through`, so the section follows the hole when the model changes. The line
 * is drawn across the whole view, as every CAD section tool draws it.
 *
 * Sheet points are composed sheet mm (SVG, y down). The wire's line is in the
 * parent's projected plane in MODEL mm (y up). The map between them is read off
 * the composed sheet itself: compose and evaluate share the edge order, and a
 * composed line edge is `to_svg` of its evaluate edge, where
 * `to_svg(p) = (ox + p.x, oy - p.y)` on the SCALED projection.
 */
import type {
  ComposedView,
  EdgeSignature,
  ProjectedViewEdge,
  SectionCutLine,
} from "../api/drawings";
import type { Point2D } from "./layout";

/** The views a cutting line can be drawn on (the wire's `SectionParentView`). */
export type SectionParent = SectionCutLine["parent"];

const PARENTS: readonly SectionParent[] = ["front", "top", "right"];

/** How far (sheet mm) a click may fall outside a view's edges and still pick it. */
const VIEW_PICK_MARGIN_MM = 6;

/** How far (sheet mm) the drawn line runs past the view's edges on each side. */
export const SECTION_LINE_OVERRUN_MM = 4;

/** `to_svg` for one view: sheet = (ox + x, oy - y) on the scaled projection. */
export interface ViewFrame {
  ox: number;
  oy: number;
}

/** The view's sheet extents (mm). */
export interface SheetRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Recover a view's projected → sheet offset from any line edge (exact: the
 * composer emits `to_svg(start)` as `x1, y1`), or from a circle's centre.
 */
export function viewFrame(
  composed: ComposedView,
  evalEdges: readonly ProjectedViewEdge[],
): ViewFrame | null {
  const edges = composed.edges ?? [];
  for (let i = 0; i < edges.length; i += 1) {
    const c = edges[i];
    const e = evalEdges[i];
    if (c === undefined || e === undefined) continue;
    if (c.kind === "line" && e.primitive === "line") {
      return { ox: c.x1 - e.start.x_mm, oy: c.y1 + e.start.y_mm };
    }
    if (c.kind === "circle" && e.center) {
      return { ox: c.cx - e.center.x_mm, oy: c.cy + e.center.y_mm };
    }
  }
  return null;
}

/** The drawn extents of a view's composed edges (sheet mm). */
export function viewRect(composed: ComposedView): SheetRect | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const e of composed.edges ?? []) {
    if (e.kind === "line") {
      xs.push(e.x1, e.x2);
      ys.push(e.y1, e.y2);
    } else if (e.kind === "circle") {
      xs.push(e.cx - e.r, e.cx + e.r);
      ys.push(e.cy - e.r, e.cy + e.r);
    } else {
      for (const p of e.points) {
        xs.push(p.x_mm);
        ys.push(p.y_mm);
      }
    }
  }
  if (xs.length === 0) return null;
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

/** The parent view (front / top / right) under a sheet point, if any. */
export function parentAt(
  views: readonly ComposedView[],
  at: Point2D,
): ComposedView | null {
  for (const view of views) {
    if (!PARENTS.includes(view.projection as SectionParent)) continue;
    const r = viewRect(view);
    if (r === null) continue;
    const m = VIEW_PICK_MARGIN_MM;
    if (
      at.x >= r.minX - m &&
      at.x <= r.maxX + m &&
      at.y >= r.minY - m &&
      at.y <= r.maxY + m
    ) {
      return view;
    }
  }
  return null;
}

/** A hole the line snaps through: its sheet centre and stored rim signature. */
export interface SnappedCentre {
  at: Point2D;
  rim: EdgeSignature;
}

/** The centre mark under a sheet point (within its circle), if any. */
export function centreAt(
  view: ComposedView,
  evalEdges: readonly ProjectedViewEdge[],
  at: Point2D,
): SnappedCentre | null {
  let best: SnappedCentre | null = null;
  let bestD = Infinity;
  for (const mark of view.centre_marks ?? []) {
    const d = Math.hypot(at.x - mark.cx, at.y - mark.cy);
    const rim = evalEdges[mark.edge_index]?.source_edge ?? null;
    if (rim === null || d > mark.r || d >= bestD) continue;
    best = { at: { x: mark.cx, y: mark.cy }, rim };
    bestD = d;
  }
  return best;
}

/** Square the second point to the first: horizontal or vertical, whichever is nearer. */
export function squareTo(a: Point2D, pointer: Point2D): Point2D {
  return Math.abs(pointer.x - a.x) >= Math.abs(pointer.y - a.y)
    ? { x: pointer.x, y: a.y }
    : { x: a.x, y: pointer.y };
}

/** The squared line through `a` toward `b`, run across the whole view. */
export function acrossView(
  a: Point2D,
  b: Point2D,
  rect: SheetRect,
): { a: Point2D; b: Point2D } {
  const o = SECTION_LINE_OVERRUN_MM;
  const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  if (horizontal) {
    const [x1, x2] =
      b.x >= a.x
        ? [rect.minX - o, rect.maxX + o]
        : [rect.maxX + o, rect.minX - o];
    return { a: { x: x1, y: a.y }, b: { x: x2, y: a.y } };
  }
  const [y1, y2] =
    b.y >= a.y
      ? [rect.minY - o, rect.maxY + o]
      : [rect.maxY + o, rect.minY - o];
  return { a: { x: a.x, y: y1 }, b: { x: a.x, y: y2 } };
}

/** A sheet point (mm) as a model point in the parent's projected plane. */
export function sheetToModel(
  frame: ViewFrame,
  scale: number,
  p: Point2D,
): { x_mm: number; y_mm: number } {
  const r = (n: number) => Math.round(n * 1e4) / 1e4;
  return {
    x_mm: r((p.x - frame.ox) / scale),
    y_mm: r((frame.oy - p.y) / scale),
  };
}

/** The letters a section may use: never I, O or Q (read as 1, 0 and O). */
const SECTION_LETTERS = [..."ABCDEFGHJKLMNPRSTUVWXYZ"];

/**
 * ASME Y14.3 / ISO 128-40 section letters: A, B, C … Z, then AA, AB, AC …, the
 * first one no section on the drawing has taken. Documents' `_SECTION_LETTERS`
 * hands them out in the same order.
 */
export function nextSectionLabel(taken: readonly string[]): string {
  const used = new Set(taken);
  for (const first of ["", ...SECTION_LETTERS]) {
    for (const second of SECTION_LETTERS) {
      if (!used.has(first + second)) return first + second;
    }
  }
  return "ZZ"; // 552 sections on one drawing: documents answers with a 409
}

/** The letters the drawing's sections already show (documents returns an
 * unlabelled one with the letter it reads as), across every sheet. */
export function takenSectionLabels(
  tree:
    | {
        sheets: readonly {
          views: readonly {
            section_params?: { label?: string | null } | null;
          }[];
        }[];
      }
    | undefined,
): string[] {
  const taken: string[] = [];
  for (const sheet of tree?.sheets ?? []) {
    for (const view of sheet.views) {
      const label = view.section_params?.label;
      if (label) taken.push(label);
    }
  }
  return taken;
}
