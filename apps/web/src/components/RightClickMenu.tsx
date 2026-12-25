/**
 * The shared `ContextMenu`, holding the keyboard while it is open. The part
 * and the sketcher have many window-level shortcuts (Escape alone has a dozen
 * owners); as a modal layer the menu gets every key first, so Escape closes the
 * menu and nothing behind it, and Enter runs the row and not the open command.
 */
import {
  ContextMenu,
  type ContextMenuHandle,
  type ContextMenuProps,
} from "@loft/design";
import { useEffect, useRef } from "react";

import { useModalLayer } from "../lib/modalGate";

/**
 * A press on the scene that closes the menu does only that: it does not also
 * pick, deselect or place a point (rule 2, "closing it changes nothing"). The
 * scene is a canvas, and what is marked `data-menu-surface`.
 */
function swallowScenePress(event: PointerEvent): boolean {
  const onScene =
    event.target instanceof Element &&
    event.target.closest("canvas, [data-menu-surface]") !== null;
  if (event.button !== 0 || !onScene) return false;
  const rest = ["mousedown", "pointerup", "mouseup", "click"] as const;
  const stop = (next: Event) => {
    next.stopPropagation();
    if (next.type === "click") off();
  };
  const off = () => {
    for (const type of rest) window.removeEventListener(type, stop, true);
    window.removeEventListener("pointerdown", off, true);
  };
  event.stopPropagation();
  for (const type of rest) window.addEventListener(type, stop, true);
  // A drag may end without a click; the next press is then an ordinary one.
  setTimeout(() => window.addEventListener("pointerdown", off, true));
  return true;
}

export type RightClickMenuProps = Omit<
  ContextMenuProps,
  "open" | "elementRef" | "handleRef"
>;

export function RightClickMenu(props: RightClickMenuProps) {
  const element = useRef<HTMLDivElement>(null);
  const menu = useRef<ContextMenuHandle>(null);
  useModalLayer("the right-click menu", element, (event) =>
    menu.current?.onKeyDown(event),
  );
  const { onClose } = props;
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (swallowScenePress(event)) onClose();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [onClose]);
  return <ContextMenu open {...props} elementRef={element} handleRef={menu} />;
}
