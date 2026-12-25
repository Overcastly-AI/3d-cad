/**
 * Dragging on the sheet with a finger. One finger drags what is on the paper; two
 * pan and zoom the page, which then cancels the drag.
 */

/** For the sheet's own `<svg>`: browsers ignore it on the shapes inside. */
export const SHEET_TOUCH = "pinch-zoom";

/** A finger that came down after the first: never part of a drag. */
export const isSecondFinger = (event: {
  pointerType: string;
  isPrimary: boolean;
}): boolean => event.pointerType === "touch" && !event.isPrimary;
