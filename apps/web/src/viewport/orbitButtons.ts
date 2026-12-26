/** Which button, or how many fingers, turn, pan and zoom the 3D view. */
import { MOUSE, TOUCH } from "three";

/**
 * The orbit rig's button maps (VP-1, VP-1a). One of these three is on the
 * controls at every press; which one is decided by the press itself, in
 * {@link Viewport}'s `onPointerDownCapture`.
 *
 * `unlocked` IS three-stdlib's own default, so 3D navigation outside the
 * sketcher is unchanged. The two `drawing` maps leave the sketcher's own
 * gesture alone: three-stdlib's `onMouseDown` reads `mouseButtons.LEFT`, and an
 * absent entry falls to its `default` branch (`state = STATE.NONE`, no pointer
 * capture, no `preventDefault`), so the press reaches the sketcher untouched.
 *
 * NB `MOUSE.ROTATE` is what three-stdlib swaps to PAN when ctrl/meta/shift is
 * down — Alt is not in that list, so `drawingAltOrbit`'s LEFT really rotates.
 */
export const ORBIT_BUTTONS: Record<
  "unlocked" | "drawing" | "drawingAltOrbit",
  Partial<Record<"LEFT" | "MIDDLE" | "RIGHT", MOUSE>>
> = {
  unlocked: { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN },
  drawing: { MIDDLE: MOUSE.ROTATE, RIGHT: MOUSE.PAN },
  drawingAltOrbit: {
    LEFT: MOUSE.ROTATE,
    MIDDLE: MOUSE.ROTATE,
    RIGHT: MOUSE.PAN,
  },
};

/**
 * Touch keeps precisely the behavior it had. `enableRotate` has to be true
 * now (it gates the rotate MOVE handler as well as the press, so a false
 * would leave the middle button orbiting nothing), and one finger defaults
 * to ROTATE — which would newly spin the view under a finger dragged across
 * a sketch. Unbinding ONE while the lock is on reproduces the old
 * `enableRotate={false}` outcome for that gesture; TWO is dolly+pan either
 * way. VP-1a reaches a TRACKPAD (whose click-drag is a mouse pointer with a
 * modifier), not a touchscreen, which has neither a middle button nor a
 * modifier key — orbit-while-drawing is still out of reach there.
 */
export const ORBIT_TOUCHES = {
  unlocked: { ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN },
  drawing: { TWO: TOUCH.DOLLY_PAN },
} as const;
