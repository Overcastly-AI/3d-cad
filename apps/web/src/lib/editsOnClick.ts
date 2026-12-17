/**
 * Does this click on a feature row or timeline chip mean EDIT rather than
 * select (benchmark 2026-12, enclosure note 6)?
 *
 * A mouse click selects, as in Fusion and SolidWorks, and a double-click
 * edits. Two activations have no double-click to reach for, so they edit:
 * the keyboard (Enter / Space on the focused control arrives as a click with
 * `detail` 0) and a touch tap (a tablet has no shortcut letter to collide
 * with, and no hover to select on).
 */
export function editsOnClick(event: {
  detail: number;
  nativeEvent: Event;
}): boolean {
  if (event.detail === 0) return true;
  const native = event.nativeEvent as Partial<PointerEvent>;
  return native.pointerType === "touch";
}
