/**
 * WHAT OPENS A ROW'S MENU in a list: a right-click, or half a second's hold
 * with one finger. The list holds the handlers and says which row was meant,
 * so the tree and the timeline open the one menu in the same two ways. (The
 * 3D view has its own, `viewport/useMenuGesture`, because a right-drag there
 * pans.)
 */
import { createHold } from "@loft/design";
import {
  type MouseEvent as ReactMouseEvent,
  useEffect,
  useRef,
  useState,
} from "react";

/** Where a menu opens, in client pixels. */
export interface MenuPlace {
  x: number;
  y: number;
  /** Opened by a finger: taller rows. */
  touch?: boolean;
}

/**
 * @param open opens the menu for what was pressed; false when that thing has
 *   none, and the browser's own menu is left alone.
 */
export function useMenuPress(
  open: (target: Element, at: MenuPlace) => boolean,
) {
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });
  const [hold] = useState(() =>
    createHold(({ target, clientX, clientY }) => {
      if (target instanceof Element)
        latest.current(target, { x: clientX, y: clientY, touch: true });
    }),
  );
  useEffect(() => hold.cancel, [hold]);
  return {
    onPointerDown: hold.down,
    onPointerMove: hold.move,
    onPointerUp: hold.end,
    onPointerCancel: hold.end,
    onContextMenu: (event: ReactMouseEvent) => {
      if (!(event.target instanceof Element)) return;
      // Some browsers send this for a long press as well.
      const claim = hold.claim();
      const at = { x: event.clientX, y: event.clientY };
      if (
        claim === "mine" ||
        latest.current(
          event.target,
          claim === "now" ? { ...at, touch: true } : at,
        )
      ) {
        event.preventDefault();
      }
    },
  };
}
