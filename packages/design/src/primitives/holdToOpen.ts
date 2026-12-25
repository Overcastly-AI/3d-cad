/**
 * HOLD TO OPEN: the touch screen's right-click. One finger held still for half
 * a second opens the menu; moving it, lifting it or adding a second finger
 * (a pan or a pinch) does not.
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

/** A timer this late means the page was stalled: a lift may be waiting. */
const STALL_MS = 50;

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
  /** The browser's own word that no other finger is down. */
  isPrimary?: boolean;
}

export interface Hold {
  down: (event: HoldPointer) => void;
  move: (event: HoldPointer) => void;
  /** The finger lifted, or the browser took the gesture. */
  end: (event: { pointerId: number }) => void;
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

export function createHold(onHold: (point: HoldPoint) => void): Hold {
  let press: (HoldPoint & { pointerId: number }) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let openedBy: number | null = null;
  /** Every finger on the glass, resting or not. */
  const fingers = new Set<number>();
  const cancel = () => {
    clearTimeout(timer);
    press = null;
  };
  return {
    down: (event) => {
      if (event.pointerType !== "touch") return;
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
      };
      const due = performance.now() + HOLD_MS;
      const open = () => {
        const held = press;
        if (held === null) return;
        press = null;
        openedBy = held.pointerId;
        swallowNextClick();
        onHold(held);
      };
      timer = setTimeout(() => {
        // On a stalled page the timer can run ahead of a finger that has
        // already lifted. Let that arrive first, or a tap opens the menu.
        if (performance.now() - due > STALL_MS) {
          timer = setTimeout(open, STALL_MS);
        } else {
          open();
        }
      }, HOLD_MS);
    },
    move: (event) => {
      if (press === null || event.pointerId !== press.pointerId) return;
      const travel = Math.hypot(
        event.clientX - press.clientX,
        event.clientY - press.clientY,
      );
      if (travel > HOLD_SLOP_PX) cancel();
    },
    end: (event) => {
      fingers.delete(event.pointerId);
      if (event.pointerId === press?.pointerId) cancel();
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
