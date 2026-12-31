/**
 * A DRAG IS NEVER A PICK (PICK-DRAG-RELEASE).
 *
 * The browser sends a click after an orbit that starts and ends on the canvas,
 * so turning the view by the part with Fillet open added whatever was under the
 * release. This watches every press at the window and keeps the FARTHEST it
 * got, so an orbit that comes back to where it began is still an orbit (r3f's
 * `event.delta` reads that one as 0). `isClick` decides, as everywhere else.
 */
import { isClick } from "../sketch/clickIntent";

interface Press {
  x: number;
  y: number;
  at: number;
  travelPx: number;
}

/** The latest press; it outlives its click, for the double-click after it. */
let press: Press | null = null;

if (typeof window !== "undefined") {
  window.addEventListener(
    "pointerdown",
    (event) => {
      if (event.isPrimary === false) return;
      press = {
        x: event.clientX,
        y: event.clientY,
        at: event.timeStamp,
        travelPx: 0,
      };
    },
    true,
  );
  const track = (event: PointerEvent) => {
    if (press === null || event.isPrimary === false) return;
    // Hovering after the release is not part of the press.
    if (event.type === "pointermove" && event.buttons === 0) return;
    press.travelPx = Math.max(
      press.travelPx,
      Math.hypot(event.clientX - press.x, event.clientY - press.y),
    );
  };
  window.addEventListener("pointermove", track, true);
  window.addEventListener("pointerup", track, true);
  // A mark rides on the body, so a small orbit that begins on one can end on
  // it too, and the browser clicks it. Stopped here, for every overlay's marks.
  // `detail` 0 is Enter or Space on a focused mark: no press, never a drag.
  window.addEventListener(
    "click",
    (event) => {
      if (event.detail === 0 || !(event.target instanceof Element)) return;
      if (event.target.closest("[data-pick-shape]") === null) return;
      if (wasDrag(event)) event.stopImmediatePropagation();
    },
    true,
  );
}

/** Did the press behind this click turn or move the view instead? */
export function wasDrag(event: { timeStamp: number }): boolean {
  if (press === null) return false;
  return !isClick({
    travelPx: press.travelPx,
    durationMs: event.timeStamp - press.at,
  });
}
