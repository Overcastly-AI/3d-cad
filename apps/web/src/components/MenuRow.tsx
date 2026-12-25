/**
 * A list row with a right-click menu, opened every way a menu opens: the right
 * button, a held finger, and Shift+F10 or the menu key from anything focused
 * in the row.
 */
import { createHold } from "@loft/design";
import {
  type ComponentPropsWithoutRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";

/** Where a row's menu was asked for. */
export interface RowMenuRequest {
  x: number;
  y: number;
  touch: boolean;
}

export interface MenuRowProps extends Omit<
  ComponentPropsWithoutRef<"li">,
  "value"
> {
  /** The element it is: a list item, or a table's row. */
  as?: "li" | "tr";
  onMenu: ((at: RowMenuRequest) => void) | undefined;
}

export function MenuRow({
  as: Row = "li",
  onMenu,
  onKeyDown,
  ...rest
}: MenuRowProps) {
  const latest = useRef(onMenu);
  useLayoutEffect(() => {
    latest.current = onMenu;
  });
  const hold = useMemo(
    () =>
      createHold(({ clientX, clientY }) =>
        latest.current?.({ x: clientX, y: clientY, touch: true }),
      ),
    [],
  );
  useEffect(() => hold.cancel, [hold]);
  const events = {
    onPointerDown: hold.down,
    onPointerMove: hold.move,
    onPointerUp: hold.end,
    onPointerCancel: hold.end,
    onContextMenu: (event: React.MouseEvent) => {
      if (onMenu === undefined) return;
      event.preventDefault();
      const claim = hold.claim();
      if (claim === "mine") return;
      onMenu({ x: event.clientX, y: event.clientY, touch: claim === "now" });
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLLIElement>) => {
      const menuKey =
        event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);
      if (!menuKey || onMenu === undefined) {
        onKeyDown?.(event);
        return;
      }
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      onMenu({ x: rect.left + 32, y: rect.bottom, touch: false });
    },
  };
  // A row's own props are common to both elements.
  const Element = Row as "li";
  return <Element {...rest} {...events} />;
}
