// @vitest-environment jsdom
/** The menu's right-click.md half: heading, submenu, reasons, keys, touch. */
import "@testing-library/jest-dom/vitest";

import {
  configure,
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { createHold, HOLD_MS } from "./holdToOpen";
import { matchesShortcut } from "./menuKeys";

// As the app runs: every effect starts twice.
configure({ reactStrictMode: true });

afterEach(cleanup);

const row = (
  key: string,
  extra: Partial<ContextMenuItem> = {},
): ContextMenuItem => ({
  key,
  label: key,
  onSelect: () => {},
  "data-testid": key,
  ...extra,
});

function open(items: ContextMenuItem[], touch = false) {
  const onClose = vi.fn();
  render(
    <ContextMenu
      open
      x={10}
      y={10}
      heading={{ label: "2 lines", detail: "Grounded" }}
      aria-label="2 lines"
      data-testid="menu"
      sections={[{ key: "s", items }]}
      onClose={onClose}
      touch={touch}
    />,
  );
  return onClose;
}

const press = (key: string, extra: object = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...extra });

describe("what the menu says", () => {
  it("names the thing, and the menu carries the name aloud", () => {
    open([row("Equal")]);
    expect(screen.getByTestId("menu-heading")).toHaveTextContent(
      "2 linesGrounded",
    );
    expect(screen.getByRole("menu", { name: "2 lines" })).toBeInTheDocument();
  });

  it("prints a blocked row's reason and not its shortcut", () => {
    const run = vi.fn();
    const onClose = open([
      row("Section view", {
        disabled: true,
        disabledReason: "Needs a body",
        shortcut: "X",
        onSelect: run,
      }),
      row("Fit", { shortcut: "F" }),
    ]);
    const blocked = screen.getByTestId("Section view");
    expect(blocked).toHaveTextContent("Needs a body");
    expect(blocked).toHaveAccessibleDescription("Needs a body");
    expect(blocked).not.toHaveTextContent("X");
    fireEvent.click(blocked);
    press("x");
    expect(run).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("draws 40 px rows for a finger", () => {
    open([row("Fit")], true);
    expect(screen.getByTestId("Fit").className).toMatch(/(^| )min-h-\[40px\]/);
  });
});

describe("the submenu", () => {
  const more = (run = () => {}) =>
    row("More", { submenu: [row("Front", { onSelect: run }), row("Top")] });

  it("opens on a click, and its row runs and closes the menu", () => {
    const run = vi.fn();
    const onClose = open([row("Fit"), more(run)]);
    const parent = screen.getByTestId("More");
    expect(parent).toHaveAttribute("aria-haspopup", "menu");
    expect(parent).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(parent);
    expect(parent).toHaveAttribute("aria-expanded", "true");
    expect(onClose).not.toHaveBeenCalled();
    const sub = screen.getByRole("menu", { name: "More" });
    fireEvent.click(within(sub).getByRole("menuitem", { name: "Front" }));
    expect(run).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("is walked into with Right and out of with Left or Escape", () => {
    const onClose = open([row("Fit"), more()]);
    press("ArrowDown");
    press("ArrowRight");
    expect(screen.getByTestId("Front")).toHaveFocus();
    press("ArrowDown");
    expect(screen.getByTestId("Top")).toHaveFocus();
    press("ArrowLeft");
    expect(screen.getByTestId("More")).toHaveFocus();
    expect(screen.queryByTestId("Front")).toBeNull();
    press("Enter");
    expect(screen.getByTestId("Front")).toHaveFocus();
    press("Escape");
    expect(screen.queryByTestId("Front")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    press("Escape");
    expect(onClose).toHaveBeenCalledOnce();
  });

  describe("under a resting pointer", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it("opens, and closes again on another row", () => {
      open([row("Fit"), more()]);
      fireEvent.pointerMove(screen.getByTestId("More"));
      act(() => void vi.advanceTimersByTime(200));
      expect(screen.getByTestId("Front")).toBeInTheDocument();
      fireEvent.pointerMove(screen.getByTestId("Fit"));
      act(() => void vi.advanceTimersByTime(200));
      expect(screen.queryByTestId("Front")).toBeNull();
    });
  });
});

describe("the keyboard stays in the menu", () => {
  it("a printed shortcut runs its row; other keys reach nothing behind", () => {
    const behind = vi.fn();
    window.addEventListener("keydown", behind);
    const run = vi.fn();
    const onClose = open([row("Equal", { shortcut: "E", onSelect: run })]);
    press("q");
    expect(run).not.toHaveBeenCalled();
    press("e");
    expect(run).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
    expect(behind).not.toHaveBeenCalled();
    window.removeEventListener("keydown", behind);
  });

  it("reads chords by the key on the board, not the character", () => {
    const mods = {
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
    };
    expect(
      matchesShortcut("Shift+4", {
        ...mods,
        key: "$",
        code: "Digit4",
        shiftKey: true,
      }),
    ).toBe(true);
    expect(matchesShortcut("4", { ...mods, key: "4", ctrlKey: true })).toBe(
      false,
    );
    expect(matchesShortcut("Del", { ...mods, key: "Delete" })).toBe(true);
    // The menu's own keys are never a row's.
    expect(matchesShortcut("Enter", { ...mods, key: "Enter" })).toBe(false);
  });
});

describe("holding a finger down", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    window.dispatchEvent(new Event("pointerdown")); // drops the click guard
    vi.useRealTimers();
  });
  const at = (x: number, pointerId = 1, pointerType = "touch") => ({
    pointerId,
    pointerType,
    clientX: x,
    clientY: 0,
    target: null,
    type: "pointerup",
    timeStamp: 0,
  });
  const start = () => {
    const opened = vi.fn();
    return { opened, hold: createHold(opened) };
  };

  it("opens after half a second, with a little drift allowed", () => {
    const { opened, hold } = start();
    hold.down(at(0));
    hold.move(at(5));
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(opened).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(opened).toHaveBeenCalledOnce();
    // The browser's own long-press event is the same gesture.
    expect(hold.claim()).toBe("mine");
  });

  it("does not open for a drag, a tap, a second finger or a mouse", () => {
    const { opened, hold } = start();
    hold.down(at(0));
    hold.move(at(20));
    vi.advanceTimersByTime(HOLD_MS);
    hold.down(at(0));
    hold.end(at(0));
    vi.advanceTimersByTime(HOLD_MS);
    hold.down(at(0));
    hold.down(at(40, 2));
    vi.advanceTimersByTime(HOLD_MS);
    hold.cancel();
    hold.down(at(0, 1, "mouse"));
    vi.advanceTimersByTime(HOLD_MS);
    expect(opened).not.toHaveBeenCalled();
    expect(hold.claim()).toBeNull();
  });

  it("lifting the finger does not also click what is under it", () => {
    const { hold } = start();
    const clicked = vi.fn();
    document.body.addEventListener("click", clicked);
    hold.down(at(0));
    vi.advanceTimersByTime(HOLD_MS);
    document.body.click();
    expect(clicked).not.toHaveBeenCalled();
    document.body.click();
    expect(clicked).toHaveBeenCalledOnce();
    document.body.removeEventListener("click", clicked);
  });
});

describe("a pinch", () => {
  it("never opens the menu, even once the first finger has moved", () => {
    vi.useFakeTimers();
    try {
      const opened = vi.fn();
      const hold = createHold(opened);
      const finger = (pointerId: number, clientX: number) => ({
        pointerId,
        pointerType: "touch",
        clientX,
        clientY: 0,
        target: null,
        type: "pointerup",
        timeStamp: 0,
      });
      hold.down(finger(1, 0));
      hold.move(finger(1, 30));
      hold.down(finger(2, 200));
      vi.advanceTimersByTime(HOLD_MS * 2);
      expect(opened).not.toHaveBeenCalled();

      // Both lifted: the next lone finger opens it again.
      hold.end(finger(1, 30));
      hold.end(finger(2, 200));
      hold.down(finger(3, 50));
      vi.advanceTimersByTime(HOLD_MS);
      expect(opened).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a lift that was never reported does not block later holds", () => {
    vi.useFakeTimers();
    try {
      const opened = vi.fn();
      const hold = createHold(opened);
      const finger = (pointerId: number) => ({
        pointerId,
        pointerType: "touch",
        clientX: 0,
        clientY: 0,
        target: null,
        type: "pointerup",
        timeStamp: 0,
        isPrimary: true,
      });
      hold.down(finger(1));
      hold.cancel();
      hold.down(finger(2));
      vi.advanceTimersByTime(HOLD_MS);
      expect(opened).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});

it("a shortcut printed with modifier signs matches its keys", () => {
  const none = {
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
  };
  expect(matchesShortcut("⇧V", { ...none, key: "V", shiftKey: true })).toBe(
    true,
  );
  expect(matchesShortcut("⇧V", { ...none, key: "v" })).toBe(false);
  expect(matchesShortcut("⌘D", { ...none, key: "d", metaKey: true })).toBe(
    true,
  );
  expect(
    matchesShortcut("⌥⇧⌘K", {
      ...none,
      key: "K",
      metaKey: true,
      shiftKey: true,
      altKey: true,
    }),
  ).toBe(true);
});
