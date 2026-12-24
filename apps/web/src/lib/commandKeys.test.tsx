import { fireEvent, render, screen } from "@testing-library/react";
import { NumberField } from "@loft/design";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useViewCommandStore, useViewHotkeys } from "../viewport/viewCommands";
import {
  isValueCharacter,
  useCommandEnter,
  useValueTyping,
} from "./commandKeys";

afterEach(() => {
  useViewCommandStore.setState({ command: null });
});

function Dialog({ ok, open = true }: { ok: () => void; open?: boolean }) {
  const [side, setSide] = useState("a");
  useCommandEnter(open ? "the test dialog" : null, ok);
  useValueTyping(open);
  useViewHotkeys(true);
  return (
    <>
      <input aria-label="Part name" defaultValue="Rev" />
      <div data-editor-card="">
        <NumberField label="Offset" defaultValue="2" />
        <NumberField label="Radius" emphasis="primary" defaultValue="5" />
        <button type="button" onClick={() => setSide("b")}>
          Side {side}
        </button>
        <input type="checkbox" aria-label="Flip" />
      </div>
    </>
  );
}

/** A click as the mouse makes it: press, focus, click. */
function mouseClick(control: HTMLElement): void {
  fireEvent.pointerDown(control);
  control.focus();
  fireEvent.click(control, { detail: 1 });
}

const chord = (digit: string, key: string) => ({
  key,
  code: `Digit${digit}`,
  shiftKey: true,
});

describe("Enter is the dialog's OK (gap 13)", () => {
  it("commits after an option or a tick box was clicked, without pressing it again", () => {
    const ok = vi.fn();
    render(<Dialog ok={ok} />);
    const option = screen.getByRole("button");
    mouseClick(option);
    expect(option).toHaveTextContent("Side b");
    // Prevented, so the browser does not press the button as well.
    expect(fireEvent.keyDown(option, { key: "Enter" })).toBe(false);
    expect(ok).toHaveBeenCalledTimes(1);
    mouseClick(screen.getByLabelText("Flip"));
    fireEvent.keyDown(screen.getByLabelText("Flip"), { key: "Enter" });
    expect(ok).toHaveBeenCalledTimes(2);
  });

  it("leaves a button reached with Tab its own Enter, and an outside field its own", () => {
    const ok = vi.fn();
    render(<Dialog ok={ok} />);
    const option = screen.getByRole("button");
    option.focus();
    expect(fireEvent.keyDown(option, { key: "Enter" })).toBe(true);
    fireEvent.keyDown(screen.getByLabelText("Part name"), { key: "Enter" });
    expect(ok).not.toHaveBeenCalled();
  });

  it("commits once however long Enter is held", () => {
    const ok = vi.fn();
    render(<Dialog ok={ok} />);
    fireEvent.keyDown(document.body, { key: "Enter" });
    fireEvent.keyDown(document.body, { key: "Enter", repeat: true });
    fireEvent.keyDown(document.body, { key: "Enter", repeat: true });
    expect(ok).toHaveBeenCalledTimes(1);
  });
});

describe("a digit is always a value (gap 10)", () => {
  it("goes to the open command's main field, then to the one last used", () => {
    render(<Dialog ok={vi.fn()} />);
    mouseClick(screen.getByRole("button"));
    fireEvent.keyDown(screen.getByRole("button"), { key: "4", code: "Digit4" });
    expect(screen.getByLabelText("Radius")).toHaveFocus();
    expect(useViewCommandStore.getState().command).toBeNull();

    screen.getByLabelText("Offset").focus();
    screen.getByLabelText("Offset").blur();
    fireEvent.keyDown(document.body, { key: "7", code: "Digit7" });
    expect(screen.getByLabelText("Offset")).toHaveFocus();
  });

  it("does nothing with no command open", () => {
    render(<Dialog ok={vi.fn()} open={false} />);
    fireEvent.keyDown(document.body, { key: "4", code: "Digit4" });
    expect(document.body).toHaveFocus();
    expect(useViewCommandStore.getState().command).toBeNull();
  });
});

describe("Shift+digit is a view, and never changes a value", () => {
  it("turns the view from a number field without typing into it", () => {
    render(<Dialog ok={vi.fn()} />);
    const radius = screen.getByLabelText("Radius");
    radius.focus();
    expect(fireEvent.keyDown(radius, chord("4", "$"))).toBe(false);
    expect(useViewCommandStore.getState().command?.kind).toBe("iso");
  });

  it("types what a value can hold: `)` in a formula, a digit on AZERTY", () => {
    render(<Dialog ok={vi.fn()} />);
    const radius = screen.getByLabelText("Radius");
    radius.focus();
    expect(fireEvent.keyDown(radius, chord("0", ")"))).toBe(true);
    expect(fireEvent.keyDown(radius, chord("4", "4"))).toBe(true);
    // …and a name keeps every character.
    const name = screen.getByLabelText("Part name");
    name.focus();
    expect(fireEvent.keyDown(name, chord("3", "#"))).toBe(true);
    expect(useViewCommandStore.getState().command).toBeNull();
  });

  it("is the value on AZERTY while a command is open, the view otherwise", () => {
    const { unmount } = render(<Dialog ok={vi.fn()} />);
    fireEvent.keyDown(document.body, chord("4", "4"));
    expect(screen.getByLabelText("Radius")).toHaveFocus();
    expect(useViewCommandStore.getState().command).toBeNull();
    unmount();
    function Idle() {
      useViewHotkeys(true);
      return null;
    }
    render(<Idle />);
    fireEvent.keyDown(document.body, chord("4", "4"));
    expect(useViewCommandStore.getState().command?.kind).toBe("iso");
  });

  it("knows which characters a value can hold", () => {
    for (const key of ["1", "a", "_", "+", "(", ")", "^", ",", "'", '"']) {
      expect(isValueCharacter(key), key).toBe(true);
    }
    for (const key of ["!", "@", "#", "$", "£", "§", "Enter"]) {
      expect(isValueCharacter(key), key).toBe(false);
    }
  });
});
