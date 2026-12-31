/**
 * The browser's keyboard, the WAI-ARIA tree pattern with a CAD tool's keys on
 * top: one Tab stop; Up and Down move; Right and Left open and close; Enter
 * edits; Space selects; F2 renames; Delete deletes; V shows or hides;
 * Shift+F10 or the menu key opens the row's menu; Alt+Up and Alt+Down move the
 * feature in the build. F2, Delete and Alt with an arrow act on the row that is
 * lit, wherever the keyboard is; with none lit they do nothing.
 *
 * Typing jumps to a name, but only once the keyboard brought the user here (a
 * Tab or an arrow). After a mouse click on a row E still means Extrude: the
 * hand is on the letters because a command comes next.
 */
import { useRef, type KeyboardEvent } from "react";

import type { MenuPlace } from "../useMenuPress";
import { moveDelta } from "./useRowReorder";

/** One row on screen. */
export interface KeyRow {
  readonly key: string;
  readonly name: string;
  readonly level: number;
  readonly open: boolean | undefined;
  readonly drawable: boolean;
}

export interface BrowserKeyActions {
  rows: () => readonly KeyRow[];
  focus: (key: string) => void;
  setOpen: (key: string, open: boolean) => void;
  select: (key: string) => void;
  edit: (key: string) => void;
  /** These change the model, so they are about what is lit, which need not be
   * the row with the keyboard. */
  rename: () => void;
  remove: () => void;
  toggleView: (key: string) => void;
  openMenu: (key: string, at: MenuPlace) => void;
  move: (delta: -1 | 1) => void;
}

/** A pause this long (ms) starts a new word. */
const WORD_PAUSE = 700;

export function useBrowserKeys(actions: BrowserKeyActions) {
  const byKeyboard = useRef(false);
  const word = useRef({ text: "", at: 0 });

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const item = event.target as HTMLElement;
    const key = item.dataset["rowKey"];
    // A rename field or a button in a note has its own keys.
    if (key === undefined || event.defaultPrevented) return;
    const rows = actions.rows();
    const at = rows.findIndex((row) => row.key === key);
    const row = rows[at];
    if (row === undefined) return;
    const done = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    const go = (index: number) => {
      done();
      byKeyboard.current = true;
      const next = rows[Math.max(0, Math.min(rows.length - 1, index))];
      if (next !== undefined) actions.focus(next.key);
    };

    const delta = moveDelta(event);
    if (delta !== null) {
      done();
      actions.move(delta);
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (
      event.key === "ContextMenu" ||
      (event.shiftKey && event.key === "F10")
    ) {
      done();
      const box = item.getBoundingClientRect();
      actions.openMenu(key, { x: box.left + 24, y: box.bottom });
      return;
    }

    const now = Date.now();
    const typing =
      word.current.text !== "" && now - word.current.at < WORD_PAUSE;
    if (!typing) word.current.text = "";
    const letter = event.key.length === 1 && /[^\s]/.test(event.key);
    if (byKeyboard.current && ((typing && event.key === " ") || letter)) {
      // V hides and shows wherever a row can be; it still counts mid-word.
      if (!typing && row.drawable && event.key === "v") {
        done();
        actions.toggleView(key);
        return;
      }
      // Shift+V isolates and ? opens the shortcuts, here as everywhere.
      if (!typing && (event.key === "V" || !/[\p{L}\p{N}]/u.test(event.key))) {
        return;
      }
      done();
      const text = word.current.text + event.key.toLowerCase();
      word.current = { text, at: now };
      // The same letter again goes to the next name that starts with it.
      const same = [...text].every((char) => char === text[0]);
      const find = same ? text.slice(0, 1) : text;
      const from = same ? at + 1 : at;
      const order = [...rows.slice(from), ...rows.slice(0, from)];
      const hit = order.find((r) => r.name.toLowerCase().startsWith(find));
      if (hit !== undefined) actions.focus(hit.key);
      return;
    }

    switch (event.key) {
      case "ArrowDown":
        return go(at + 1);
      case "ArrowUp":
        return go(at - 1);
      case "Home":
        return go(0);
      case "End":
        return go(rows.length - 1);
      case "ArrowRight":
        if (row.open === false) {
          done();
          actions.setOpen(key, true);
        } else if (
          row.open === true &&
          (rows[at + 1]?.level ?? 0) > row.level
        ) {
          go(at + 1);
        } else done();
        return;
      case "ArrowLeft":
        if (row.open === true) {
          done();
          actions.setOpen(key, false);
        } else {
          let parent = at;
          while (parent > 0 && (rows[parent]?.level ?? 0) >= row.level) {
            parent -= 1;
          }
          go(row.level === 1 ? at : parent);
        }
        return;
      case "Enter":
        done();
        return actions.edit(key);
      case " ":
        done();
        return actions.select(key);
      case "F2":
        done();
        return actions.rename();
      case "Delete":
      case "Backspace":
        done();
        return actions.remove();
      default:
    }
  };

  return {
    onKeyDown,
    onKeyUp: (event: KeyboardEvent<HTMLElement>) => {
      // Tab lands here: its key-up is the first this tree hears of it.
      if (event.key === "Tab") byKeyboard.current = true;
    },
    onPointerDown: () => {
      byKeyboard.current = false;
    },
  };
}
