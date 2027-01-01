/**
 * HOLD TO OPEN: the touch screen's right-click. One finger held still for half
 * a second opens the menu; moving it, lifting it or adding a second finger
 * (a pan or a pinch) does not. The viewport's Select Other is the same gesture
 * with the mouse, a little quicker.
 *
 * The press is judged by its events' own times. On a busy page the timer and the
 * release are both late, and the timer can come first: a quick click must not
 * open anything, and a press that was held must.
 *
 * `createHold` is the plain half, for a surface that already has pointer
 * handlers of its own; `useHoldToOpen` is the same thing as props for a row.
 */
import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

/** How long a finger rests before the menu opens. */
export const HOLD_MS = 500;
/** How far a resting finger may drift. A fingertip is steadier than it looks. */
export const HOLD_SLOP_PX = 8;

/** The page runs freely for this long before a hold opens; a timer later than
 * this means it did not, and a lift may be waiting. */
const SETTLE_MS = 50;

export interface HoldPoint {
  clientX: number;
  clientY: number;
  /** What was under the finger when it went down. */
  target: EventTarget | null;
}

interface HoldPointer {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  target: EventTarget | null;
  /** When it happened, which on a busy page is well before it is handled. */
  timeStamp: number;
  /** The browser's own word that no other finger is down. */
  isPrimary?: boolean;
}

export interface Hold {
  down: (event: HoldPointer) => void;
  move: (event: HoldPointer) => void;
  /** The finger lifted, or the browser took the gesture. */
  end: (event: { pointerId: number; type: string; timeStamp: number }) => void;
  /** Forget any press in progress (unmount, or another way in opened it). */
  cancel: () => void;
  /**
   * A `contextmenu` event arrived; some browsers send their own for a long
   * press. `"mine"`: this press already opened the menu, so ignore the event.
   * `"now"`: the browser was first, so open now. `null`: no finger is down.
   */
  claim: () => "mine" | "now" | null;
}

/**
 * Lifting the finger that opened the menu must not also click what is under
 * it: that would pick, or place a sketch point, behind the menu.
 */
function swallowNextClick(): void {
  const stop = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    off();
  };
  const off = () => {
    window.removeEventListener("click", stop, true);
    window.removeEventListener("pointerdown", off, true);
  };
  window.addEventListener("click", stop, true);
  window.addEventListener("pointerdown", off, true);
}

export interface HoldOptions {
  /** How long the press rests before it is a hold. */
  ms?: number;
  /** How far it may drift, in CSS px. */
  slopPx?: number;
  /** Which presses can be a hold: one finger, unless told otherwise. */
  takes?: (event: { pointerType: string }) => boolean;
}

export function createHold(
  onHold: (point: HoldPoint) => void,
  {
    ms = HOLD_MS,
    slopPx = HOLD_SLOP_PX,
    takes = (event) => event.pointerType === "touch",
  }: HoldOptions = {},
): Hold {
  let press: (HoldPoint & { pointerId: number; since: number }) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let openedBy: number | null = null;
  /** Every finger on the glass, resting or not. */
  const fingers = new Set<number>();
  const cancel = () => {
    clearTimeout(timer);
    press = null;
  };
  const open = () => {
    const held = press;
    if (held === null) return;
    cancel();
    openedBy = held.pointerId;
    swallowNextClick();
    onHold(held);
  };
  /** Open after `wait`, in which a lift that is waiting arrives first. */
  const settle = (wait: number, then: () => void) => {
    const due = performance.now() + wait;
    timer = setTimeout(() => {
      if (performance.now() - due > SETTLE_MS) settle(SETTLE_MS, open);
      else then();
    }, wait);
  };
  return {
    down: (event) => {
      if (!takes(event)) return;
      // A lift that never reached us must not block every later hold.
      if (event.isPrimary === true) fingers.clear();
      // The first finger may have moved already, so no press is waiting; with it
      // still down this is a pinch all the same.
      const second = fingers.size > 0 || event.isPrimary === false;
      fingers.add(event.pointerId);
      cancel();
      openedBy = null;
      if (second) return;
      press = {
        pointerId: event.pointerId,
        clientX: event.clientX,
        clientY: event.clientY,
        target: event.target,
        // From when the page took the press, as the timer counts: never earlier
        // than the press, so a quick one cannot become a hold.
        since: Math.max(event.timeStamp, performance.now()),
      };
      settle(ms - SETTLE_MS, () => settle(SETTLE_MS, open));
    },
    move: (event) => {
      if (press === null || event.pointerId !== press.pointerId) return;
      const travel = Math.hypot(
        event.clientX - press.clientX,
        event.clientY - press.clientY,
      );
      if (travel > slopPx) cancel();
    },
    end: (event) => {
      fingers.delete(event.pointerId);
      if (event.pointerId === press?.pointerId) {
        // Held long enough, on a page too busy to say so while it was down.
        const held = event.timeStamp - press.since >= ms;
        if (event.type === "pointerup" && held) open();
        else cancel();
      }
      if (event.pointerId === openedBy) openedBy = null;
    },
    cancel,
    claim: () => {
      if (openedBy !== null) return "mine";
      if (press === null) return null;
      openedBy = press.pointerId;
      cancel();
      swallowNextClick();
      return "now";
    },
  };
}

/** Pointer handlers for a row that opens its menu when held. */
export function useHoldToOpen(onHold: (point: HoldPoint) => void): {
  onPointerDown: (event: ReactPointerEvent) => void;
  onPointerMove: (event: ReactPointerEvent) => void;
  onPointerUp: (event: ReactPointerEvent) => void;
  onPointerCancel: (event: ReactPointerEvent) => void;
} {
  const latest = useRef(onHold);
  useEffect(() => {
    latest.current = onHold;
  });
  const [hold] = useState(() => createHold((point) => latest.current(point)));
  useEffect(() => hold.cancel, [hold]);
  return {
    onPointerDown: hold.down,
    onPointerMove: hold.move,
    onPointerUp: hold.end,
    onPointerCancel: hold.end,
  };
}
