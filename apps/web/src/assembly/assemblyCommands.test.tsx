import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  type AssemblyCommand,
  supersededCommands,
  useOneCommand,
} from "./assemblyCommands";

const command = (name: string, open: boolean): AssemblyCommand => ({
  name,
  open,
  cancel: () => undefined,
});
const names = (commands: AssemblyCommand[]) => commands.map((c) => c.name);

describe("supersededCommands", () => {
  it("keeps the command that was just opened", () => {
    const both = [command("mate", true), command("pattern", true)];
    expect(names(supersededCommands(both, new Set(["pattern"])))).toEqual([
      "pattern",
    ]);
    expect(names(supersededCommands(both, new Set(["mate"])))).toEqual([
      "mate",
    ]);
  });

  it("leaves a single command alone", () => {
    expect(
      supersededCommands(
        [command("mate", false), command("pattern", true)],
        new Set(),
      ),
    ).toEqual([]);
  });
});

function Workspace({ ok }: { ok: () => void }) {
  const [pattern, setPattern] = useState(false);
  const [joint, setJoint] = useState(false);
  useOneCommand([
    { name: "mate", open: joint, cancel: () => setJoint(false), ok },
    { name: "pattern", open: pattern, cancel: () => setPattern(false), ok },
  ]);
  return (
    <>
      <button onClick={() => setPattern((v) => !v)}>Pattern</button>
      <button onClick={() => setJoint((v) => !v)}>Joint</button>
      <input aria-label="filter" />
      {pattern ? <p>pattern open</p> : null}
      {joint ? <p>joint open</p> : null}
      <div data-editor-card="">
        <button>Slider</button>
        <input type="checkbox" aria-label="Flip" />
        <input aria-label="offset" />
      </div>
    </>
  );
}

/** What a mouse does: press, focus, click (`detail` 1). */
function mouseClick(name: string) {
  const button = screen.getByRole("button", { name });
  fireEvent.pointerDown(button);
  button.focus();
  fireEvent.click(button, { detail: 1 });
}

describe("useOneCommand", () => {
  it("cancels the open command when another starts", () => {
    render(<Workspace ok={vi.fn()} />);
    mouseClick("Pattern");
    expect(screen.getByText("pattern open")).toBeInTheDocument();
    mouseClick("Joint");
    expect(screen.queryByText("pattern open")).toBeNull();
    expect(screen.getByText("joint open")).toBeInTheDocument();
  });

  it("takes Esc and Enter wherever the mouse left focus", () => {
    const ok = vi.fn();
    render(<Workspace ok={ok} />);
    mouseClick("Pattern");
    // Still on the band's own button.
    fireEvent.keyDown(screen.getByRole("button", { name: "Pattern" }), {
      key: "Enter",
    });
    expect(ok).toHaveBeenCalledTimes(1);
    // On the canvas after a pick, on a clicked option, on a tick box, in a cell.
    fireEvent.keyDown(document.body, { key: "Enter" });
    mouseClick("Slider");
    fireEvent.keyDown(screen.getByRole("button", { name: "Slider" }), {
      key: "Enter",
    });
    fireEvent.keyDown(screen.getByLabelText("Flip"), { key: "Enter" });
    fireEvent.keyDown(screen.getByLabelText("offset"), { key: "Enter" });
    expect(ok).toHaveBeenCalledTimes(5);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByText("pattern open")).toBeNull();
  });

  it("leaves Enter to a control reached with Tab, and to other fields", () => {
    const ok = vi.fn();
    render(<Workspace ok={ok} />);
    mouseClick("Pattern");
    screen.getByRole("button", { name: "Slider" }).focus();
    fireEvent.keyDown(screen.getByRole("button", { name: "Slider" }), {
      key: "Enter",
    });
    fireEvent.keyDown(screen.getByLabelText("filter"), { key: "Enter" });
    expect(ok).not.toHaveBeenCalled();
  });
});
