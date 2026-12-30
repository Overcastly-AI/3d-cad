/**
 * Where the keyboard is in a browser tree: its one Tab stop, the row that is
 * brought into view, the row that takes over from a deleted one, and the row a
 * closed menu goes back to.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import type { KeyRow } from "./useBrowserKeys";

/** The nearest ancestor that scrolls. */
function scrollerOf(element: HTMLElement | null): HTMLElement | null {
  let at = element?.parentElement ?? null;
  while (at !== null && !/auto|scroll/.test(getComputedStyle(at).overflowY)) {
    at = at.parentElement;
  }
  return at;
}

export function useTreeFocus({
  rows,
  selectedKey,
  menuKey,
  focusRequest,
  onFocusServed,
  renamingKey = null,
}: {
  /** The rows on screen, top to bottom. */
  rows: readonly KeyRow[];
  selectedKey: string | null;
  /** The row whose menu is open. */
  menuKey: string | null;
  /** A row to scroll to and focus as soon as it is on screen. */
  focusRequest: string | null;
  onFocusServed: () => void;
  renamingKey?: string | null;
}) {
  const treeRef = useRef<HTMLDivElement>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const has = (key: string) => rows.some((row) => row.key === key);
  const tabKey =
    [focusKey, selectedKey].find((key) => key !== null && has(key)) ??
    rows[0]?.key;

  const elementOf = useCallback(
    (key: string) =>
      treeRef.current?.querySelector<HTMLElement>(
        `[data-row-key="${CSS.escape(key)}"]`,
      ) ?? null,
    [],
  );
  const focusRow = useCallback(
    (key: string) => {
      setFocusKey(key);
      const element = elementOf(key);
      element?.focus({ preventScroll: true });
      element?.scrollIntoView?.({ block: "nearest" });
    },
    [elementOf],
  );

  // "Go to it", and the row that takes over from a deleted one.
  useLayoutEffect(() => {
    if (focusRequest === null || elementOf(focusRequest) === null) return;
    if (!has(focusRequest) || renamingKey === focusRequest) return;
    onFocusServed();
    focusRow(focusRequest);
  });
  const next = useRef<{ gone: string; key: string } | null>(null);
  useEffect(() => {
    const heir = next.current;
    if (heir === null || has(heir.gone)) return;
    next.current = null;
    const active = document.activeElement;
    if (active === null || active === document.body) focusRow(heir.key);
  });
  /** *key*'s row is about to go: its neighbor takes the keyboard. */
  const passOn = (key: string) => {
    const at = rows.findIndex((row) => row.key === key);
    if (at === -1) return;
    const heir = rows[at + 1] ?? rows[at - 1];
    if (heir !== undefined) next.current = { gone: key, key: heir.key };
  };

  // A menu opened on a row hands the keyboard back to it when it closes, unless
  // what was chosen took it somewhere (a rename field, an editor). One opened
  // in the 3D view or the timeline lights its row too, but the keyboard was
  // never here.
  const menuWas = useRef<string | null>(null);
  const openedOn = useRef<string | null>(null);
  const menuOpens = (key: string) => {
    openedOn.current = key;
  };
  useEffect(() => {
    const was = menuWas.current;
    menuWas.current = menuKey;
    if (was === null || menuKey !== null) return;
    const own = openedOn.current === was;
    openedOn.current = null;
    if (!own) return;
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active === null || active === document.body) focusRow(was);
    });
    return () => cancelAnimationFrame(frame);
  }, [menuKey, focusRow]);

  return {
    treeRef,
    tabKey,
    setFocusKey,
    elementOf,
    focusRow,
    passOn,
    menuOpens,
  };
}

/**
 * Bring what was selected elsewhere into view: once its row can be seen, and
 * again whenever the list gets shorter. An editor opening in the same column
 * must not cover the row it edits, and it takes its height some frames later.
 *
 * @param key what is selected, or null while there is nothing to show; `show`
 *   runs again when it changes
 */
export function useReveal(
  treeRef: React.RefObject<HTMLElement | null>,
  key: string | null,
  show: () => void,
) {
  const latest = useRef(show);
  useLayoutEffect(() => {
    latest.current = show;
  });
  useEffect(() => {
    if (key === null) return;
    const now = () => latest.current();
    const frame = requestAnimationFrame(now);
    const list = scrollerOf(treeRef.current);
    let height = list?.clientHeight ?? 0;
    const observer =
      list === null || typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            if (list.clientHeight < height) now();
            height = list.clientHeight;
          });
    if (list !== null) observer?.observe(list);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [treeRef, key]);
}
