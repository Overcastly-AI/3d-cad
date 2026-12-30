/**
 * ContextMenu — the right-click menu, drawn in the same machine-shop idiom as
 * {@link Flyout}: a square-cornered anvil card with hairline rules, scribed
 * icons, and an engraved `Kbd` accelerator on every row that has one. One
 * reusable primitive (fix the primitive, never the instance): the viewport,
 * the trees and the registers all open it, passing their own sections.
 *
 * What it can say (docs/design/workspace-redesign/right-click.md):
 *  - a HEADING naming the thing the rows act on ("2 lines");
 *  - rows in ruled sections, one of which may open ONE level of submenu;
 *  - a blocked row stays, gray, with its reason printed under it, so nobody
 *    has to hover to find out why.
 *
 * Keyboard: arrows, Home/End, Enter, Right/Left into and out of a submenu,
 * Escape closes and hands focus back. A row's own shortcut runs the row, so a
 * printed key is always a live one.
 *
 * Positioning: opens at the pointer (`x`/`y`, viewport-relative `position:
 * fixed`), then a layout pass nudges it back inside the window so a corner
 * click never clips the menu off-screen.
 */
import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { ReactNode, Ref, RefObject } from "react";

import { formatChord } from "../chord";
import { cx } from "../cx";
import { CaretDownIcon } from "./icons";
import { matchesShortcut, type MenuKeyPress } from "./menuKeys";
import { Kbd } from "./ToolButton";

export interface ContextMenuItem {
  /** Stable key + default test-id suffix. */
  key: string;
  /** Row label. */
  label: string;
  /** Optional scribed glyph. */
  icon?: ReactNode;
  /**
   * Optional keyboard accelerator chip. Pass it only when the key works at
   * this moment; a blocked row never prints one.
   */
  shortcut?: string | undefined;
  /** What the row is for, in a few words under its label. */
  description?: string | undefined;
  /** A quiet fact at the row's right: "Last used". */
  detail?: string | undefined;
  /** What the row does. A row with a `submenu` opens that instead. */
  onSelect: () => void;
  disabled?: boolean;
  /**
   * Why the row is gated ("Model a body first"), printed under its label and
   * read out through `aria-describedby`. A gated row is `aria-disabled` rather
   * than natively disabled, so it stays in the accessibility tree.
   */
  disabledReason?: string;
  /** Destructive action (delete) — reads in the flag color. */
  danger?: boolean;
  /** The rows this one opens beside it. One level: these cannot nest. */
  submenu?: readonly ContextMenuItem[] | undefined;
  "data-testid"?: string;
  "aria-label"?: string;
}

export interface ContextMenuSection {
  /** Stable key. */
  key: string;
  /** Optional tracked-caps group header. */
  label?: string;
  items: readonly ContextMenuItem[];
}

export interface ContextMenuHeading {
  /** The thing the menu acts on: "2 lines", "Pillow block <2>". */
  label: string;
  icon?: ReactNode;
  /** A quiet fact about it, at the right: "Grounded". */
  detail?: string | undefined;
}

export interface ContextMenuNote {
  /** A sentence about every row: what the file leaves out, why none can run. */
  text: string;
  /** `flag` for something the user must act on. */
  tone: "flag" | "quiet";
  "data-testid"?: string;
}

export interface ContextMenuHandle {
  /** Give the menu a key press its owner received on its behalf. */
  onKeyDown: (event: MenuKeyEvent) => void;
}

/** The parts of a key event the menu reads: React's and the DOM's both fit. */
export type MenuKeyEvent = MenuKeyPress & {
  preventDefault: () => void;
  stopPropagation: () => void;
};

export interface ContextMenuProps {
  /** Whether the menu is mounted/open. */
  open: boolean;
  /** Pointer x in viewport pixels (clientX). */
  x: number;
  /** Pointer y in viewport pixels (clientY). */
  y: number;
  /** Which edge of the card sits at `x`: `end` hangs it from its right edge. */
  align?: "start" | "end";
  /**
   * The button this menu hangs from, if any. A press on it is the button's to
   * answer (it closes the menu), not a press outside.
   */
  triggerRef?: RefObject<HTMLElement | null>;
  /** The row that takes focus on open; the first enabled one otherwise. */
  initialKey?: string | undefined;
  /** One sentence over the rows, and the menu's accessible description. */
  note?: ContextMenuNote | undefined;
  /** Names the thing the rows act on; the menu's first line. */
  heading?: ContextMenuHeading | undefined;
  sections: readonly ContextMenuSection[];
  /** Close request (outside click, Escape, item pick, scroll/resize). */
  onClose: () => void;
  /** Opened by a finger: 40 px rows. A touch screen gets them regardless. */
  touch?: boolean;
  /** The card element, for an owner that holds the keyboard for the menu. */
  elementRef?: Ref<HTMLDivElement>;
  handleRef?: Ref<ContextMenuHandle>;
  "data-testid"?: string;
  "aria-label": string;
}

/**
 * Estimated menu size for the first paint's clamp (refined after measure), and
 * the `min-w-[14rem]` the card is drawn at. Exported because an ANCHORED opener
 * (`OverflowMenu`) has to right-align the card to its trigger before the card
 * exists to be measured.
 */
export const MENU_MIN_WIDTH = 224;

/** Space kept between a menu and the window's edge. */
const EDGE = 4;

/**
 * How long the pointer rests on a row before a submenu opens or closes. Long
 * enough to cross a neighbouring row on the way into the open submenu.
 */
const SUBMENU_DELAY_MS = 140;

const CARD =
  "max-h-[calc(100vh-8px)] min-w-[14rem] max-w-[20rem] overflow-y-auto border border-etch bg-anvil py-1 shadow-[0_8px_24px_rgba(0,0,0,0.5)]";

const selectable = (item: ContextMenuItem): boolean => item.disabled !== true;

/** The next selectable index from `from`, walking by `step`, wrapping. */
function nextSelectable(
  items: readonly ContextMenuItem[],
  from: number,
  step: 1 | -1,
): number | null {
  const count = items.length;
  for (let n = 0; n < count; n++) {
    const index = (((from + n * step) % count) + count) % count;
    const item = items[index];
    if (item !== undefined && selectable(item)) return index;
  }
  return null;
}

/** One row, in the menu or in its submenu. */
function MenuRow({
  item,
  id,
  touch,
  expanded,
  rowRef,
  onActivate,
  onPoint,
}: {
  item: ContextMenuItem;
  id: string;
  touch: boolean;
  /** Set on a row that opens a submenu: is it open? */
  expanded?: boolean | undefined;
  rowRef: (el: HTMLButtonElement | null) => void;
  onActivate: () => void;
  onPoint: () => void;
}) {
  const gated = item.disabled === true;
  const reason = gated ? item.disabledReason : undefined;
  const reasonId = `${id}-reason`;
  const descriptionId = `${id}-description`;
  const described = [
    ...(item.description === undefined ? [] : [descriptionId]),
    ...(reason === undefined ? [] : [reasonId]),
  ].join(" ");
  return (
    <button
      ref={rowRef}
      id={id}
      type="button"
      role="menuitem"
      tabIndex={-1}
      aria-disabled={gated || undefined}
      aria-describedby={described === "" ? undefined : described}
      aria-haspopup={expanded === undefined ? undefined : "menu"}
      aria-expanded={expanded}
      title={reason}
      data-testid={item["data-testid"]}
      aria-label={item["aria-label"] ?? item.label}
      onClick={onActivate}
      onPointerMove={(event) => {
        if (event.pointerType !== "touch") onPoint();
      }}
      className={cx(
        "flex w-full select-none items-center gap-2.5 px-3 py-1.5 text-left",
        "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass",
        touch
          ? "min-h-[40px]"
          : "min-h-target-dense [@media(pointer:coarse)]:min-h-[40px]",
        gated
          ? "cursor-not-allowed text-gauge"
          : item.danger
            ? "text-flag hover:bg-flag/10 focus:bg-flag/10"
            : "text-mist hover:bg-hairline focus:bg-hairline",
        expanded && "bg-hairline",
      )}
    >
      <span
        aria-hidden
        className={cx(
          "flex w-4 shrink-0 items-center justify-center",
          item.danger && !gated ? "text-flag" : "text-gauge",
        )}
      >
        {item.icon}
      </span>
      <span className="min-w-0 grow font-body text-xs">
        <span className="block">{item.label}</span>
        {item.description === undefined ? null : (
          <span id={descriptionId} className="block text-2xs text-gauge">
            {item.description}
          </span>
        )}
        {reason === undefined ? null : (
          <span id={reasonId} className="block text-2xs text-gauge">
            {reason}
          </span>
        )}
      </span>
      {item.detail === undefined ? null : (
        <span className="shrink-0 font-body text-2xs text-gauge">
          {item.detail}
        </span>
      )}
      {item.shortcut !== undefined && !gated ? (
        <Kbd>{formatChord(item.shortcut)}</Kbd>
      ) : null}
      {expanded === undefined ? null : (
        <CaretDownIcon size={12} className="-rotate-90 text-gauge" />
      )}
    </button>
  );
}

export function ContextMenu(props: ContextMenuProps) {
  // Mounted only while open, so every opening starts from fresh state.
  return props.open ? <OpenMenu {...props} /> : null;
}

function OpenMenu({
  x,
  y,
  align = "start",
  triggerRef,
  initialKey,
  note,
  heading,
  sections,
  onClose,
  touch = false,
  elementRef,
  handleRef,
  "data-testid": testid,
  "aria-label": ariaLabel,
}: ContextMenuProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const subRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const subRowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const menuId = useId();
  const [pos, setPos] = useState({ left: x, top: y });
  /**
   * The open submenu's row, and whether the keyboard should walk into it. By
   * key: the rows of an open menu may change above it.
   */
  const [sub, setSub] = useState<{ key: string; enter: boolean } | null>(null);
  const [subPos, setSubPos] = useState<{ left: number; top: number } | null>(
    null,
  );
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  const items = sections.flatMap((section) => section.items);
  const subAt = items.findIndex((item) => item.key === sub?.key);
  const subIndex = subAt < 0 ? null : subAt;
  const subItems =
    (subIndex === null ? undefined : items[subIndex]?.submenu) ?? [];
  useImperativeHandle(elementRef, () => cardRef.current as HTMLDivElement, []);

  // Clamp inside the window once measured.
  useLayoutEffect(() => {
    const rect = cardRef.current?.getBoundingClientRect();
    const w = rect?.width || MENU_MIN_WIDTH;
    const h = rect?.height || 0;
    const left = align === "end" ? x - w : x;
    setPos({
      left: Math.max(EDGE, Math.min(left, window.innerWidth - w - EDGE)),
      top: Math.max(EDGE, Math.min(y, window.innerHeight - h - EDGE)),
    });
  }, [x, y, align, sections]);

  // The submenu sits beside its row: on the right, or on the left when the
  // right has no room.
  useLayoutEffect(() => {
    if (subIndex === null) {
      setSubPos(null);
      return;
    }
    const row = rowRefs.current[subIndex]?.getBoundingClientRect();
    const card = cardRef.current?.getBoundingClientRect();
    const own = subRef.current?.getBoundingClientRect();
    if (row === undefined || card === undefined || own === undefined) return;
    const right = card.right - 1;
    const left =
      right + own.width + EDGE <= window.innerWidth
        ? right
        : Math.max(EDGE, card.left - own.width + 1);
    const top = Math.max(
      EDGE,
      Math.min(row.top - 5, window.innerHeight - own.height - EDGE),
    );
    setSubPos({ left, top });
  }, [subIndex, pos]);

  // Focus return (FINDINGS burn-down 2026-07-25 #9): remember what held focus
  // when the menu opened and hand it back when the menu closes, so a keyboard
  // user who presses Escape lands back on the feature row they came from
  // instead of on <body>. Read while rendering, once: an effect runs twice under
  // StrictMode, and the second time the first row already has focus.
  //
  // It defers to a DELIBERATE focus move: an item whose action focuses
  // something (Rename → the inline field) has already placed the caret, and
  // the menu's own row is gone by cleanup time, so we only restore when focus
  // fell back to the document body.
  const [trigger] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  useEffect(
    () => () => {
      if (trigger === null || !trigger.isConnected) return;
      const now = document.activeElement;
      if (now !== null && now !== document.body) return;
      trigger.focus();
    },
    [trigger],
  );

  const focusRow = useCallback((index: number | null) => {
    if (index !== null) {
      rowRefs.current[index]?.focus({ preventScroll: false });
    }
  }, []);

  // Focus the first enabled row on open, or the card, so Escape still works.
  useEffect(() => {
    const wanted = items.findIndex((item) => item.key === initialKey);
    const first = nextSelectable(items, Math.max(0, wanted), 1);
    if (first === null) cardRef.current?.focus();
    else focusRow(first);
    // Once, on open.
  }, []);

  // A submenu opened from the keyboard takes focus on its first row, once it
  // has been placed.
  const enterSub = sub?.enter === true && subPos !== null;
  useEffect(() => {
    if (!enterSub) return;
    const first = nextSelectable(subItems, 0, 1);
    if (first !== null) subRowRefs.current[first]?.focus();
  }, [enterSub, subIndex]);

  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  // Dismiss on outside pointer, or on scroll/resize (the anchor would drift).
  useEffect(() => {
    const inside = (event: Event) =>
      event.target instanceof Node && cardRef.current?.contains(event.target);
    const onPointerDown = (event: PointerEvent) => {
      const onTrigger =
        event.target instanceof Node &&
        triggerRef?.current?.contains(event.target) === true;
      if (!inside(event) && !onTrigger) onClose();
    };
    // Only a scroll that carries the anchor away: one elsewhere on the page
    // (the timeline following the latest step) or in the menu does not.
    const onScroll = (event: Event) => {
      if (inside(event)) return;
      const box = event.target;
      if (box instanceof Element && box !== document.documentElement) {
        const { left, right, top, bottom } = box.getBoundingClientRect();
        if (x < left || x > right || y < top || y > bottom) return;
      }
      onClose();
    };
    const onResize = () => onClose();
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", onResize);
    // A scroll made before the menu opened is told of after it, but before the
    // next frame's callbacks: listen from there.
    const frame = requestAnimationFrame(() =>
      window.addEventListener("scroll", onScroll, true),
    );
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", onResize);
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [onClose, triggerRef, x, y]);

  const activate = (item: ContextMenuItem) => {
    if (!selectable(item)) return;
    item.onSelect();
    onClose();
  };
  const activateRow = (index: number, enter: boolean) => {
    const item = items[index];
    if (item === undefined || !selectable(item)) return;
    clearTimeout(hoverTimer.current);
    if (item.submenu === undefined) activate(item);
    else setSub({ key: item.key, enter });
  };
  const closeSub = () => {
    focusRow(subIndex);
    setSub(null);
  };

  // The pointer moves the one highlight, and rests to open a submenu.
  const pointAt = (index: number) => {
    const item = items[index];
    if (item === undefined || !selectable(item)) return;
    const row = rowRefs.current[index];
    if (row === null || row === undefined) return;
    if (document.activeElement === row && subIndex === null) {
      if (item.submenu === undefined) return;
    } else if (subIndex === null) {
      row.focus({ preventScroll: true });
    }
    if (index === subIndex) {
      clearTimeout(hoverTimer.current);
      return;
    }
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => {
      row.focus({ preventScroll: true });
      setSub(
        item.submenu === undefined ? null : { key: item.key, enter: false },
      );
    }, SUBMENU_DELAY_MS);
  };

  const onKeyDown = (event: MenuKeyEvent) => {
    const focused = document.activeElement;
    const inSub = subRowRefs.current.findIndex(
      (el) => el !== null && el === focused,
    );
    const walkingSub = subIndex !== null && inSub >= 0;
    const list = walkingSub ? subItems : items;
    const refs = walkingSub ? subRowRefs : rowRefs;
    const current = refs.current.findIndex(
      (el) => el !== null && el === focused,
    );
    const focusAt = (from: number, step: 1 | -1) => {
      const to = nextSelectable(list, from, step);
      if (to !== null) refs.current[to]?.focus();
    };
    const took = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (/^(Arrow|Home$|End$|Tab$)/.test(event.key)) {
      clearTimeout(hoverTimer.current);
    }
    switch (event.key) {
      case "ArrowDown":
        took();
        focusAt(current + 1, 1);
        return;
      case "ArrowUp":
        took();
        focusAt(current < 0 ? list.length - 1 : current - 1, -1);
        return;
      case "Home":
        took();
        focusAt(0, 1);
        return;
      case "End":
        took();
        focusAt(list.length - 1, -1);
        return;
      case "ArrowRight":
        took();
        if (!walkingSub && items[current]?.submenu !== undefined) {
          activateRow(current, true);
        }
        return;
      case "ArrowLeft":
        took();
        if (subIndex !== null) closeSub();
        return;
      case "Escape":
        took();
        if (walkingSub) closeSub();
        else onClose();
        return;
      case "Tab":
        // A context menu is modal-ish: keep focus inside, wrap with arrows.
        took();
        focusAt(
          event.shiftKey ? current - 1 : current + 1,
          event.shiftKey ? -1 : 1,
        );
        return;
      case "Enter":
      case " ":
        // The focused row is a button, so the browser presses it. A submenu
        // opened this way is walked into.
        event.stopPropagation();
        if (!walkingSub && items[current]?.submenu !== undefined) {
          event.preventDefault();
          activateRow(current, true);
        }
        return;
    }
    // A printed shortcut runs its row. Nothing reaches the page behind.
    const all = [...items, ...items.flatMap((item) => item.submenu ?? [])];
    const hit = all.find(
      (item) =>
        selectable(item) &&
        item.submenu === undefined &&
        item.shortcut !== undefined &&
        matchesShortcut(item.shortcut, event),
    );
    event.stopPropagation();
    if (hit === undefined) return;
    event.preventDefault();
    activate(hit);
  };
  useImperativeHandle(handleRef, () => ({ onKeyDown }));

  let flat = 0;
  return (
    <div
      ref={cardRef}
      id={menuId}
      role="menu"
      tabIndex={-1}
      aria-label={ariaLabel}
      aria-describedby={note === undefined ? undefined : `${menuId}-note`}
      data-testid={testid}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      style={{ position: "fixed", left: pos.left, top: pos.top }}
      className={cx("z-menu outline-none", CARD)}
    >
      {heading === undefined ? null : (
        <div
          role="presentation"
          data-testid={testid === undefined ? undefined : `${testid}-heading`}
          className="mb-1 flex min-h-[1.75rem] items-center gap-2.5 border-b border-hairline px-3 pb-1.5 pt-0.5 font-body text-xs font-semibold text-mist"
        >
          {heading.icon === undefined ? null : (
            <span
              aria-hidden
              className="flex w-4 shrink-0 items-center justify-center text-brass"
            >
              {heading.icon}
            </span>
          )}
          <span className="min-w-0 truncate">{heading.label}</span>
          {heading.detail === undefined ? null : (
            <span className="ml-auto shrink-0 pl-3 font-normal text-gauge">
              {heading.detail}
            </span>
          )}
        </div>
      )}
      {note === undefined ? null : (
        <p
          id={`${menuId}-note`}
          role="presentation"
          data-testid={note["data-testid"]}
          className={cx(
            "mb-1 border-b border-hairline px-3 pb-2 pt-1 font-body text-xs",
            note.tone === "flag" ? "text-flag" : "text-gauge",
          )}
        >
          {note.text}
        </p>
      )}
      {sections.map((section, si) => (
        <div
          key={section.key}
          role="group"
          aria-label={section.label}
          className={cx(si > 0 && "mt-1 border-t border-hairline pt-1")}
        >
          {section.label ? (
            <div
              aria-hidden
              className="px-3 pb-1 pt-0.5 font-display text-2xs uppercase tracking-[0.16em] text-gauge"
            >
              {section.label}
            </div>
          ) : null}
          {section.items.map((item) => {
            const index = flat++;
            return (
              <MenuRow
                key={item.key}
                item={item}
                id={`${menuId}-${item.key}`}
                touch={touch}
                expanded={
                  item.submenu === undefined ? undefined : index === subIndex
                }
                rowRef={(el) => {
                  rowRefs.current[index] = el;
                }}
                onActivate={() => activateRow(index, false)}
                onPoint={() => pointAt(index)}
              />
            );
          })}
        </div>
      ))}
      {subIndex === null ? null : (
        <div
          ref={subRef}
          role="menu"
          aria-label={items[subIndex]?.label}
          data-testid={testid === undefined ? undefined : `${testid}-submenu`}
          onPointerMove={() => clearTimeout(hoverTimer.current)}
          style={{
            position: "fixed",
            left: subPos?.left ?? 0,
            top: subPos?.top ?? 0,
            visibility: subPos === null ? "hidden" : undefined,
          }}
          className={cx("z-menu", CARD)}
        >
          {subItems.map((item, index) => (
            <MenuRow
              key={item.key}
              item={item}
              id={`${menuId}-sub-${item.key}`}
              touch={touch}
              rowRef={(el) => {
                subRowRefs.current[index] = el;
              }}
              onActivate={() => activate(item)}
              onPoint={() => {
                if (selectable(item)) {
                  subRowRefs.current[index]?.focus({ preventScroll: true });
                }
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
