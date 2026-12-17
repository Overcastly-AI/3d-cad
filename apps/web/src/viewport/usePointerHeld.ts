import { useEffect, useState } from "react";

/**
 * Is a pointer button down right now? A held pointer means the gesture belongs
 * to the CAMERA (Alt-orbit, middle-pan) or to nothing at all — the select tool
 * commits on the release, and only if the pointer barely travelled (`isClick`).
 * Either way no click is being aimed, so the word would be a label chasing the
 * cursor across the frame: motion that says nothing, which is the definition of
 * decoration this project treats as a defect (mandate 3c).
 *
 * Window-level, capturing, and `pointercancel`-aware, because the release that
 * ends an orbit is frequently delivered somewhere other than the sheet.
 */
export function usePointerHeld(): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const down = () => setHeld(true);
    const up = () => setHeld(false);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, []);
  return held;
}
