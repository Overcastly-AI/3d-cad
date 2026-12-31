import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { gaugeField, publishGaugeField } from "../features/gaugeFields";
import { liveCancelRungs } from "../lib/modalGate";
import type { GaugeCell } from "./gaugeText";
import { useGaugeCell } from "./useGaugeCell";

/** The panel's field: what is typed is its text at once. */
function field(id: string, text: string, error: string | null = null): void {
  publishGaugeField(id, {
    text,
    error,
    hint: null,
    write: (next) => field(id, next),
  });
}
const text = (id: string) => gaugeField(id)?.text;

const submit = vi.fn();
const closeCommand = vi.fn();
let grip: HTMLDivElement;

beforeEach(() => {
  vi.clearAllMocks();
  field("diameter", "8");
  field("depth", "20");
  grip = document.createElement("div");
  grip.tabIndex = 0;
  document.body.append(grip);
  grip.focus();
  window.addEventListener("keydown", closeCommand);
});
afterEach(() => {
  window.removeEventListener("keydown", closeCommand);
  document.body.replaceChildren();
});

/**
 * A hole's tag, with its inputs committed only when `commit` says so: as in
 * the app, where that is another React root and comes a frame or two later.
 */
function tag() {
  const cells = ["diameter", "depth"].map((id) => ({ field: id }) as GaugeCell);
  const inputs: (HTMLInputElement | null)[] = [null, null];
  const hook = renderHook(() => useGaugeCell("hole", cells, { current: grip }));
  const now = () => hook.result.current;
  const listen = (event: KeyboardEvent) =>
    void now().keyWhileOpening(event, submit);
  window.addEventListener("keydown", listen, true);
  return {
    ...hook,
    now,
    inputs,
    /** Open the first cell with a digit, as the grip does. */
    digit: (key: string) =>
      act(() => {
        now().openCell(0);
        now().typeInCell(key, 0);
      }),
    /** Keys at whatever has the keyboard, with nothing rendered between. */
    keys: (...keys: string[]) =>
      act(() => {
        for (const key of keys)
          (document.activeElement ?? document.body).dispatchEvent(
            new KeyboardEvent("keydown", {
              key,
              bubbles: true,
              cancelable: true,
            }),
          );
      }),
    /** The tag's own root renders: the open cell's input, and only that. */
    commit: () =>
      act(() => {
        const open = now().typingRef.current?.cell;
        for (const i of [0, 1] as const) {
          const old = inputs[i];
          if (i !== open && old) {
            old.remove();
            inputs[i] = null;
            now().attachCell(null, i);
            now().leaveCell(i);
          }
        }
        if (open === undefined) return;
        const input = inputs[open] ?? document.createElement("input");
        if (!input.isConnected) document.body.append(input);
        inputs[open] = input;
        now().attachCell(input, open);
      }),
    /** The cell being left renders once more before it goes. */
    lateCommit: (i: 0 | 1) => act(() => now().attachCell(inputs[i]!, i)),
    end: () => {
      window.removeEventListener("keydown", listen, true);
      hook.unmount();
    },
  };
}

describe("keys typed before an opened cell has the keyboard", () => {
  it("a number, then Tab, then the other cell's number", () => {
    const t = tag();
    t.digit("6");
    t.keys("Tab", "2", "5");
    expect([text("diameter"), text("depth")]).toEqual(["6", "25"]);
    t.commit();
    expect(t.inputs[1]).toHaveFocus();
    expect(t.inputs[1]).toHaveValue("25");
    t.end();
  });

  it("Tab from a cell that has it, then a digit", () => {
    const t = tag();
    t.digit("6");
    t.commit();
    expect(t.inputs[0]).toHaveFocus();
    // The input has the keyboard, so this Tab is its own.
    act(() => void t.now().tabOn(false));
    t.lateCommit(0);
    t.keys("3");
    expect([text("diameter"), text("depth")]).toEqual(["6", "3"]);
    t.commit();
    expect(t.inputs[1]).toHaveFocus();
    // Escape puts back the depth's own text.
    t.keys("Escape");
    expect([text("diameter"), text("depth")]).toEqual(["6", "20"]);
    t.end();
  });

  it("Tab past the last size is the browser's, to move the keyboard on", () => {
    const t = tag();
    t.digit("6");
    t.keys("Tab", "2");
    const last = new KeyboardEvent("keydown", {
      key: "Tab",
      bubbles: true,
      cancelable: true,
    });
    act(() => void grip.dispatchEvent(last));
    expect(last.defaultPrevented).toBe(false);
    expect(t.now().typingRef.current).toBeNull();
    expect([text("diameter"), text("depth")]).toEqual(["6", "2"]);
    t.end();
  });

  it("a fraction, Backspace and arrows are the cell's text, or nothing", () => {
    const t = tag();
    t.digit("1");
    t.keys("Backspace", "2", " ", "3", "/", "4", "ArrowUp", "Home");
    expect(text("diameter")).toBe("2 3/4");
    // Not the grip's, and not a shortcut's.
    expect(closeCommand).not.toHaveBeenCalled();
    t.keys("Enter");
    expect(submit).toHaveBeenCalledTimes(1);
    t.end();
  });

  it("Escape is the tag's, and the next one the command's", () => {
    const t = tag();
    t.digit("4");
    t.keys("5", "Escape");
    expect(text("diameter")).toBe("8");
    expect(closeCommand).not.toHaveBeenCalled();
    t.keys("Escape");
    expect(closeCommand).toHaveBeenCalledTimes(1);
    act(() => void t.now().openCell(0));
    t.end();
    expect(liveCancelRungs()).toEqual([]);
  });

  it("a key in another field, or a shortcut, is left alone", () => {
    const t = tag();
    t.digit("4");
    const other = document.createElement("input");
    document.body.append(other);
    other.focus();
    t.keys("7", "Tab");
    expect(text("diameter")).toBe("4");
    expect(closeCommand).toHaveBeenCalledTimes(2);
    t.end();
  });
});

it("Tab opens a cell with its number selected; a digit goes after itself", () => {
  const t = tag();
  act(() => void t.now().openCell(0));
  t.commit();
  const first = t.inputs[0]!;
  expect([first.selectionStart, first.selectionEnd]).toEqual([0, 1]);
  t.end();
  const again = tag();
  again.digit("6");
  again.commit();
  expect(again.inputs[0]!.selectionStart).toBe(1);
  again.end();
});

it("a digit on the grip leaves a refused second cell's text to the panel", () => {
  const t = tag();
  act(() => void t.now().openCell(1));
  t.commit();
  field("depth", "nope", "Not a number");
  act(() => t.now().typeInCell("nope", 1));
  grip.focus();
  t.digit("5");
  t.commit();
  expect([text("diameter"), text("depth")]).toEqual(["5", "nope"]);
  t.keys("Escape");
  expect([text("diameter"), text("depth")]).toEqual(["8", "nope"]);
  t.end();
});
