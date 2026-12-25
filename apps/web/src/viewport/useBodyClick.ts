/**
 * A CLICK ON THE BODY OR BESIDE IT, with no command open.
 *
 * It listens to the browser's click, not to the scene's: a finger that drags or
 * pinches never sends one, and a hold that opened the menu swallows it. A mouse
 * does send one after an orbit, so the travel decides, by the sketcher's rule
 * (`clickIntent`). What is there is asked of the scene (`bodyProbe`).
 */
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";

import { isClick } from "../sketch/clickIntent";
import { type BodyHit, bodyProbe } from "./bodyProbe";

interface Press {
  x: number;
  y: number;
  at: number;
  /** The farthest the pointer got, so an orbit that comes back is one. */
  travelPx: number;
}

export function useBodyClick(
  viewportRef: RefObject<HTMLElement | null>,
  /** Null: over empty space. Undefined: something else has the clicks. */
  onClick: ((hit: BodyHit | null) => void) | undefined,
) {
  const latest = useRef(onClick);
  useLayoutEffect(() => {
    latest.current = onClick;
  });
  const armed = onClick !== undefined;
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!armed || viewport === null) return;
    let press: Press | null = null;
    const down = (event: PointerEvent) => {
      // The press that closes an open menu does only that. Read before the
      // menu hears of the press.
      const closesMenu = document.querySelector('[role="menu"]') !== null;
      press =
        event.button === 0 && event.isPrimary !== false && !closesMenu
          ? {
              x: event.clientX,
              y: event.clientY,
              at: event.timeStamp,
              travelPx: 0,
            }
          : null;
    };
    const move = (event: PointerEvent) => {
      if (press === null) return;
      press.travelPx = Math.max(
        press.travelPx,
        Math.hypot(event.clientX - press.x, event.clientY - press.y),
      );
    };
    const click = (event: MouseEvent) => {
      const from = press;
      press = null;
      const { target } = event;
      if (from === null || event.defaultPrevented) return;
      if (!(target instanceof HTMLCanvasElement)) return;
      if (target.closest("[data-viewport-chrome]") !== null) return;
      const gesture = {
        travelPx: from.travelPx,
        durationMs: event.timeStamp - from.at,
      };
      const probe = bodyProbe.current;
      if (probe === null || !isClick(gesture)) return;
      latest.current?.(probe(event.clientX, event.clientY));
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, true);
    viewport.addEventListener("click", click);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      viewport.removeEventListener("click", click);
    };
  }, [armed, viewportRef]);
}
