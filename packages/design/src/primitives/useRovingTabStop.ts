/**
 * ONE TAB STOP FOR A TOOLBAR (WAI-ARIA toolbar pattern): Tab enters on the
 * button last used and leaves past the whole bar; Left/Right walk its buttons
 * and wrap, Home/End jump to the ends. Every new tool used to push everything
 * after the bar one Tab press further away.
 *
 * It works on the DOM rather than through each button's props because the
 * bar's members are many components (tools, menu triggers, action cells) and
 * one that forgot to opt in would silently be a second Tab stop.
 *
 * What it leaves alone:
 *  - a gated tool (`aria-disabled`) stays in the walk, so its reason is read;
 *  - a text field or select keeps its own Tab stop: it needs the arrows;
 *  - an open menu's rows, and a sheet hung from the bar
 *    (`data-band-overlay`), are not the bar's buttons;
 *  - a visually hidden (`sr-only`) or folded group is skipped, so focus never goes
 *    somewhere it cannot be seen.
 */
import {
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
} from "react";

const NOT_MEMBERS =
  '[role="menu"], [role="dialog"], [role="alertdialog"], [data-band-overlay], .sr-only, [data-folded="on"] > :first-child, [data-folded="rare"] > :first-child > button:not([data-label-priority]), [hidden]';

function belongs(bar: HTMLElement, button: HTMLElement): boolean {
  const outside = button.closest(NOT_MEMBERS);
  return outside === null || !bar.contains(outside);
}

/** The bar's buttons in reading order, each a place the arrows can stop. */
function membersOf(bar: HTMLElement): HTMLButtonElement[] {
  return Array.from(bar.querySelectorAll("button")).filter(
    (button) => !button.disabled && belongs(bar, button),
  );
}

export function useRovingTabStop(barRef: RefObject<HTMLElement | null>): {
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
} {
  /** The button last focused; Tab comes back to it. */
  const last = useRef<HTMLButtonElement | null>(null);

  const refresh = useCallback(() => {
    const bar = barRef.current;
    if (bar === null) return;
    const members = membersOf(bar);
    const stop =
      last.current !== null && members.includes(last.current)
        ? last.current
        : members[0];
    for (const button of bar.querySelectorAll("button")) {
      if (members.includes(button)) button.tabIndex = button === stop ? 0 : -1;
      else if (button.closest(".sr-only") !== null) button.tabIndex = -1;
    }
  }, [barRef]);

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (bar === null) return;
    refresh();
    const onFocusIn = (event: FocusEvent) => {
      const button = event.target;
      if (!(button instanceof HTMLButtonElement) || !belongs(bar, button))
        return;
      last.current = button;
      refresh();
    };
    bar.addEventListener("focusin", onFocusIn);
    // Tools come and go with the mode, and a command hides the rest.
    const observer =
      typeof MutationObserver === "undefined"
        ? null
        : new MutationObserver(refresh);
    observer?.observe(bar, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["disabled", "data-folded"],
    });
    return () => {
      bar.removeEventListener("focusin", onFocusIn);
      observer?.disconnect();
    };
  }, [barRef, refresh]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      const bar = barRef.current;
      if (bar === null || event.defaultPrevented) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
        return;
      const members = membersOf(bar);
      const at = members.indexOf(event.target as HTMLButtonElement);
      if (at < 0) return;
      let to: number;
      if (event.key === "ArrowRight") to = (at + 1) % members.length;
      else if (event.key === "ArrowLeft")
        to = (at - 1 + members.length) % members.length;
      else if (event.key === "Home") to = 0;
      else if (event.key === "End") to = members.length - 1;
      else return;
      event.preventDefault();
      // Home is also the viewport's Home view; on the bar it is the bar's.
      event.stopPropagation();
      members[to]?.focus();
    },
    [barRef],
  );

  return { onKeyDown };
}
