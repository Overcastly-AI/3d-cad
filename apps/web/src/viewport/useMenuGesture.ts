/**
 * WHAT OPENS THE VIEWPORT'S RIGHT-CLICK MENU: a right-click, half a second's
 * hold with one finger, Shift+F10 or the menu key. Nothing else does.
 *
 * Right-drag PANS (FINDINGS burn-down #4). The orbit rig binds the right button
 * to pan and its own `contextmenu` handler only `preventDefault()`s, so the
 * event still reaches the viewport. The gate is the click-slop test, on the
 * FARTHEST the pointer got from the press, so a pan that comes back to where it
 * started is still a pan. Browsers send `contextmenu` at different moments:
 *
 *  - on PRESS (Linux, macOS): the travel is not known yet, so the request is
 *    held and released when the button comes up;
 *  - on RELEASE (Windows): the travel is already recorded.
 */
import { createHold } from "@loft/design";
import {
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";

import { isTypingTarget } from "../lib/isTypingTarget";
import { useGlobalKeys } from "../lib/modalGate";
import { isDragGesture, type PointerPoint } from "./contextMenuGesture";

/** Where the menu was asked for, and what was there. */
export interface MenuRequest {
  /** Client pixels. From the keyboard: the middle of the viewport. */
  x: number;
  y: number;
  /** The element pointed at, or the focused one from the keyboard. */
  target: Element | null;
  from: "mouse" | "touch" | "keyboard";
}

interface RightPress {
  down: PointerPoint;
  dragged: boolean;
  released: boolean;
}

const asElement = (target: EventTarget | null): Element | null =>
  target instanceof Element ? target : null;

/** On a panel over the scene: the scene's menu would be about the wrong thing. */
const onChrome = (target: EventTarget | null): boolean =>
  asElement(target)?.closest("[data-viewport-chrome]") != null;

/**
 * Does the menu key belong to the viewport? It does when nothing in particular
 * is focused, or a control in the scene or the command band is. A panel's rows
 * have menus of their own, so a focused row keeps the key.
 */
function viewportTakesMenuKey(
  viewport: HTMLElement,
  target: EventTarget | null,
): boolean {
  const focused = asElement(target);
  if (focused === null || focused === document.body) return true;
  if (focused.closest('[role="toolbar"]') !== null) return true;
  return viewport.contains(focused) && !onChrome(focused);
}

export function useMenuGesture(
  viewportRef: RefObject<HTMLElement | null>,
  onOpen: ((request: MenuRequest) => void) | undefined,
) {
  const latest = useRef(onOpen);
  useLayoutEffect(() => {
    latest.current = onOpen;
  });
  const press = useRef<RightPress | null>(null);
  const waiting = useRef<MenuRequest | null>(null);

  const hold = useMemo(
    () =>
      createHold(({ clientX, clientY, target }) => {
        if (isTypingTarget(target) || onChrome(target)) return;
        latest.current?.({
          x: clientX,
          y: clientY,
          target: asElement(target),
          from: "touch",
        });
      }),
    [],
  );
  useEffect(() => hold.cancel, [hold]);

  useGlobalKeys(
    "the viewport's menu key",
    onOpen === undefined
      ? null
      : (event) => {
          const menuKey =
            event.key === "ContextMenu" ||
            (event.key === "F10" && event.shiftKey);
          const viewport = viewportRef.current;
          if (!menuKey || viewport === null) return;
          if (!viewportTakesMenuKey(viewport, event.target)) return;
          event.preventDefault();
          const rect = viewport.getBoundingClientRect();
          onOpen({
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
            target: asElement(event.target),
            from: "keyboard",
          });
        },
  );

  return useMemo(() => {
    const travel = (event: ReactPointerEvent) => {
      const gesture = press.current;
      if (gesture === null || gesture.released) return;
      const at = { x: event.clientX, y: event.clientY };
      if (isDragGesture(gesture.down, at)) gesture.dragged = true;
    };
    return {
      onPointerDown: (event: ReactPointerEvent) => {
        hold.down(event);
        if (event.button !== 2) return;
        press.current = {
          down: { x: event.clientX, y: event.clientY },
          dragged: false,
          released: false,
        };
        waiting.current = null;
      },
      onPointerMove: (event: ReactPointerEvent) => {
        hold.move(event);
        travel(event);
      },
      onPointerUp: (event: ReactPointerEvent) => {
        hold.end(event);
        const gesture = press.current;
        if (event.button !== 2 || gesture === null) return;
        travel(event);
        gesture.released = true;
        const request = waiting.current;
        if (request === null) return; // the contextmenu event is still to come
        waiting.current = null;
        press.current = null;
        if (!gesture.dragged) latest.current?.(request);
      },
      onPointerCancel: hold.end,
      onContextMenu: (event: ReactMouseEvent) => {
        // A text field keeps the browser's own menu: paste, spelling.
        if (latest.current === undefined || isTypingTarget(event.target)) {
          return;
        }
        event.preventDefault();
        const claim = hold.claim();
        if (claim === "mine" || onChrome(event.target)) return;
        const request: MenuRequest = {
          x: event.clientX,
          y: event.clientY,
          target: asElement(event.target),
          from: claim === "now" ? "touch" : "mouse",
        };
        const gesture = press.current;
        if (gesture !== null && !gesture.released) {
          waiting.current = request;
          return;
        }
        press.current = null;
        if (gesture?.dragged !== true) latest.current?.(request);
      },
    };
  }, [hold]);
}
