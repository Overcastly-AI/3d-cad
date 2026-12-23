// @vitest-environment jsdom
/**
 * The command band's keyboard: one Tab stop, arrows within, and an open menu
 * that owns the keys which would otherwise act on the page behind it.
 */
import "@testing-library/jest-dom/vitest";

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CommandBand } from "./CommandBand";
import { ToolButton } from "./ToolButton";
import { ToolGroup } from "./ToolGroup";

afterEach(cleanup);

const item = (key: string, disabled = false) => ({
  key,
  label: key,
  icon: <i />,
  disabled,
  onSelect: () => undefined,
});

function Band({
  extra = false,
  locked = false,
  allDisabled = false,
}: {
  extra?: boolean;
  locked?: boolean;
  allDisabled?: boolean;
}) {
  return (
    <CommandBand>
      <div className={locked ? "sr-only" : ""}>
        <ToolGroup
          eyebrow="Create"
          more={[item("Pipe", allDisabled), item("Coil", allDisabled)]}
          moreTestId="more"
        >
          <ToolButton icon={<i />} label="Sketch" />
          <ToolButton
            icon={<i />}
            label="Extrude"
            disabled
            caption="Draw a sketch first"
          />
          {extra ? <ToolButton icon={<i />} label="Rib" /> : null}
        </ToolGroup>
      </div>
      <input aria-label="Scale" />
      {locked ? <button type="button">Cancel</button> : null}
      <button type="button">STEP</button>
      <div data-band-overlay>
        <button type="button">Sheet button</button>
      </div>
    </CommandBand>
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const press = (key: string) =>
  fireEvent.keyDown(document.activeElement as Element, { key });
/** The band's buttons Tab would stop on. */
const stops = () =>
  Array.from(document.querySelectorAll("button"))
    .filter((b) => b.tabIndex === 0)
    .map((b) => b.getAttribute("aria-label") ?? b.textContent);

describe("CommandBand — one Tab stop", () => {
  it("is a toolbar whose first button alone takes Tab, sheets apart", () => {
    render(<Band />);
    expect(screen.getByRole("toolbar")).toHaveAccessibleName("Tools");
    expect(stops()).toEqual(["More Create tools", "Sheet button"]);
    expect(screen.getByLabelText("Scale").tabIndex).toBe(0);
  });

  it("walks with Left and Right, wraps, and jumps with Home and End", () => {
    render(<Band />);
    button("More Create tools").focus();
    press("ArrowRight");
    expect(button("Sketch")).toHaveFocus();
    press("End");
    expect(button("STEP")).toHaveFocus();
    press("ArrowRight");
    expect(button("More Create tools")).toHaveFocus();
    press("ArrowLeft");
    expect(button("STEP")).toHaveFocus();
    press("Home");
    expect(button("More Create tools")).toHaveFocus();
  });

  it("stops on a gated tool, so its reason is read", () => {
    render(<Band />);
    button("Sketch").focus();
    press("ArrowRight");
    expect(button("Extrude")).toHaveFocus();
    expect(button("Extrude")).toHaveAccessibleDescription(
      "Draw a sketch first",
    );
  });

  it("remembers the button last used, and adds no stop for a new tool", async () => {
    const { rerender } = render(<Band />);
    button("Sketch").focus();
    button("Sketch").blur();
    rerender(<Band extra />);
    await waitFor(() => expect(button("Rib").tabIndex).toBe(-1));
    expect(stops()).toEqual(["Sketch", "Sheet button"]);
  });

  it("skips tools a command has hidden, and returns to them after", async () => {
    const { rerender } = render(<Band />);
    button("Sketch").focus();
    rerender(<Band locked />);
    await waitFor(() => expect(stops()).toEqual(["Cancel", "Sheet button"]));
    rerender(<Band />);
    await waitFor(() => expect(stops()).toEqual(["Sketch", "Sheet button"]));
  });

  it("leaves a text field its arrows, and the page every other key", () => {
    const onWindow = vi.fn();
    window.addEventListener("keydown", onWindow);
    render(<Band />);
    screen.getByLabelText("Scale").focus();
    press("Home");
    expect(screen.getByLabelText("Scale")).toHaveFocus();
    button("Sketch").focus();
    press("e");
    expect(onWindow).toHaveBeenCalledTimes(2);
    press("Home");
    expect(onWindow).toHaveBeenCalledTimes(2);
    window.removeEventListener("keydown", onWindow);
  });
});

describe("an open band menu owns Escape and Delete", () => {
  it("keeps Delete and Backspace from the page, and only while open", () => {
    const onWindow = vi.fn();
    window.addEventListener("keydown", onWindow);
    render(<Band />);
    fireEvent.click(button("More Create tools"));
    expect(screen.getByRole("menuitem", { name: "Pipe" })).toHaveFocus();
    press("Delete");
    press("Backspace");
    // A browser that leaves focus on the page after a click.
    fireEvent.keyDown(document.body, { key: "Delete" });
    expect(onWindow).not.toHaveBeenCalled();
    expect(screen.getByRole("menu")).toBeInTheDocument();
    press("Escape");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(button("More Create tools")).toHaveFocus();
    press("Delete");
    expect(onWindow).toHaveBeenCalledTimes(1);
    window.removeEventListener("keydown", onWindow);
  });

  it("closes on Escape when every row is disabled", () => {
    render(<Band allDisabled />);
    button("More Create tools").focus();
    fireEvent.click(button("More Create tools"));
    expect(button("More Create tools")).toHaveFocus();
    press("Escape");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes when the arrows carry focus along the band", () => {
    render(<Band allDisabled />);
    button("More Create tools").focus();
    fireEvent.click(button("More Create tools"));
    press("ArrowRight");
    expect(button("Sketch")).toHaveFocus();
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
