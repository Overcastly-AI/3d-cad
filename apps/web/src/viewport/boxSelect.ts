/**
 * BOX SELECT (benchmark 2026-12, top-15 item 15; bracket note 4) — the
 * SolidWorks convention in the part workspace and in the sketch:
 *
 *  - dragged LEFT TO RIGHT, a WINDOW: it takes what lies wholly inside it;
 *  - dragged RIGHT TO LEFT, a CROSSING: it also takes what it crosses.
 *
 * The window is drawn with a solid line and the crossing with a dashed one,
 * as SolidWorks and AutoCAD draw them, so the rule is on screen while you
 * drag. This module is the pure half (the rule, the geometry) plus the one
 * store the viewport's rectangle and the part pick share.
 */
import { create } from "zustand";

/** A dragged box in CLIENT px: where the press was, where the pointer is. */
export interface BoxDrag {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type BoxMode = "window" | "crossing";

/** Left to right is a window; right to left a crossing. */
export function boxMode(drag: BoxDrag): BoxMode {
  return drag.x1 >= drag.x0 ? "window" : "crossing";
}

/** How far a press must travel before it is a box and not a click (px). */
export const BOX_MIN_DRAG_PX = 4;

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function normalise(drag: BoxDrag): Rect {
  return {
    left: Math.min(drag.x0, drag.x1),
    right: Math.max(drag.x0, drag.x1),
    top: Math.min(drag.y0, drag.y1),
    bottom: Math.max(drag.y0, drag.y1),
  };
}

function inside(r: Rect, x: number, y: number): boolean {
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

/**
 * The stretch of segment a-b inside the rectangle, as [from, to] fractions of
 * it, or null when they do not touch (Liang-Barsky clip).
 */
export function segmentSpan(
  r: Rect,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): [number, number] | null {
  const dx = bx - ax;
  const dy = by - ay;
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    return t0 <= t1;
  };
  return clip(-dx, ax - r.left) &&
    clip(dx, r.right - ax) &&
    clip(-dy, ay - r.top) &&
    clip(dy, r.bottom - ay)
    ? [t0, t1]
    : null;
}

/**
 * Is a screen polyline (flat x,y pairs) taken by this box? A window wants
 * every point inside; a crossing wants any segment to touch it.
 */
export function polylineTaken(
  points: readonly number[],
  drag: BoxDrag,
  mode: BoxMode = boxMode(drag),
): boolean {
  const r = normalise(drag);
  if (points.length < 2) return false;
  if (mode === "window") {
    for (let i = 0; i + 1 < points.length; i += 2) {
      if (!inside(r, points[i] ?? NaN, points[i + 1] ?? NaN)) return false;
    }
    return true;
  }
  if (points.length === 2) return inside(r, points[0] ?? NaN, points[1] ?? NaN);
  for (let i = 0; i + 3 < points.length; i += 2) {
    if (
      segmentSpan(
        r,
        points[i] ?? NaN,
        points[i + 1] ?? NaN,
        points[i + 2] ?? NaN,
        points[i + 3] ?? NaN,
      ) !== null
    )
      return true;
  }
  return false;
}

/** What an armed part pick offers the viewport's box gesture. */
export interface PartBoxTarget {
  /**
   * May a box start from this press? False over the model (a face or an
   * edge's corridor), where a press orbits or picks, and off this pick's own
   * canvas (the view cube has its own).
   */
  startsBox: (press: {
    clientX: number;
    clientY: number;
    target: EventTarget | null;
  }) => boolean;
  /** Take what the box selects. */
  select: (drag: BoxDrag, mode: BoxMode) => void;
}

interface BoxSelectState {
  /** The box being dragged, for the rectangle on screen; null at rest. */
  drag: BoxDrag | null;
  /** Abandon the box being dragged (Escape), or null at rest. */
  cancel: (() => void) | null;
  /** The armed part pick that takes a box, or null. */
  part: PartBoxTarget | null;
  setPart: (part: PartBoxTarget | null) => void;
}

export const useBoxSelectStore = create<BoxSelectState>((set) => ({
  drag: null,
  cancel: null,
  part: null,
  setPart: (part) => set({ part }),
}));

/**
 * Follow one box drag from a press on the window: draws the rectangle through
 * the store, calls `done` on release if the pointer travelled, and swallows
 * the click the release produces so it cannot also pick or clear. Only the
 * pressing pointer is followed. Escape (`SelectionBox` binds it to `cancel`)
 * and a pointercancel take nothing.
 */
export function trackBoxDrag(
  start: { clientX: number; clientY: number; pointerId: number },
  done: (drag: BoxDrag, mode: BoxMode) => void,
): void {
  let drag: BoxDrag | null = null;
  let cancelled = false;
  const rest = () => useBoxSelectStore.setState({ drag: null, cancel: null });
  const cancel = () => {
    // The button is still down: keep listening, so its click is swallowed.
    cancelled = true;
    rest();
  };
  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== start.pointerId || cancelled) return;
    const next = {
      x0: start.clientX,
      y0: start.clientY,
      x1: event.clientX,
      y1: event.clientY,
    };
    if (
      drag === null &&
      Math.hypot(next.x1 - next.x0, next.y1 - next.y0) < BOX_MIN_DRAG_PX
    )
      return;
    drag = next;
    useBoxSelectStore.setState({ drag, cancel });
  };
  const swallow = (event: MouseEvent) => {
    event.stopPropagation();
    event.preventDefault();
  };
  const stop = () => {
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onCancel, true);
    rest();
  };
  const onCancel = (event: PointerEvent) => {
    if (event.pointerId === start.pointerId) stop();
  };
  const onUp = (event: PointerEvent) => {
    if (event.pointerId !== start.pointerId) return;
    stop();
    if (drag === null) return;
    window.addEventListener("click", swallow, { capture: true, once: true });
    // A release with no click after it (off the canvas) must not leave the
    // swallow armed for an unrelated later click.
    setTimeout(() => window.removeEventListener("click", swallow, true), 0);
    if (!cancelled) done(drag, boxMode(drag));
  };
  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onCancel, true);
}

/**
 * Start a part box from this press, if one may. While a part pick that takes a
 * box is armed, a plain left press on EMPTY space draws a window/crossing box
 * instead of orbiting, as a SolidWorks left-drag does; a press on the model
 * still orbits, so the view is never more than a drag away.
 */
export function startPartBox(press: {
  clientX: number;
  clientY: number;
  target: EventTarget | null;
  pointerId: number;
  button: number;
  pointerType: string;
  altKey: boolean;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}): boolean {
  const { part } = useBoxSelectStore.getState();
  if (part === null || press.button !== 0 || press.pointerType === "touch")
    return false;
  if (press.altKey || press.shiftKey || press.ctrlKey || press.metaKey)
    return false;
  if (!part.startsBox(press)) return false;
  // The pick armed at the RELEASE takes it: none, if the command has closed.
  trackBoxDrag(press, (drag, mode) =>
    useBoxSelectStore.getState().part?.select(drag, mode),
  );
  return true;
}
