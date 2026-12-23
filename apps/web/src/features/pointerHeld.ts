/**
 * Is a pointer button down? For work that must not land in the middle of a
 * gesture (a gauge drag, an orbit): wait while `held()`, resume in `onRelease`.
 *
 * A release can be lost (let go outside the window, a system dialog), so a move
 * with no button down and the window losing focus both count as one.
 */
export interface PointerHeld {
  held: () => boolean;
  stop: () => void;
}

export function watchPointerHeld(onRelease: () => void): PointerHeld {
  let down = false;
  const press = () => {
    down = true;
  };
  const release = () => {
    if (!down) return;
    down = false;
    onRelease();
  };
  const move = (event: PointerEvent) => {
    if (event.buttons === 0) release();
  };
  // Capture: the gauge stops its own pointer events from bubbling.
  window.addEventListener("pointerdown", press, true);
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
  window.addEventListener("pointermove", move, true);
  window.addEventListener("blur", release);
  return {
    held: () => down,
    stop: () => {
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", release, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("blur", release);
    },
  };
}
