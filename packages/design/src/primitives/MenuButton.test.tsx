// @vitest-environment jsdom
/** The button half of a menu: opening, closing, and the anchor. */
import "@testing-library/jest-dom/vitest";

import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MenuButton } from "./MenuButton";

configure({ reactStrictMode: true });
afterEach(cleanup);

function setup(props: Partial<Parameters<typeof MenuButton>[0]> = {}) {
  render(
    <MenuButton
      label="Export"
      data-testid="b"
      sections={[
        {
          key: "all",
          items: [
            { key: "a", label: "First", onSelect: vi.fn() },
            {
              key: "z",
              label: "Second",
              description: "What it is for",
              detail: "Last used",
              onSelect: vi.fn(),
            },
          ],
        },
      ]}
      {...props}
    >
      Go
    </MenuButton>,
  );
  return screen.getByTestId("b");
}

describe("MenuButton", () => {
  it("closes on a second press, as a pointer sends it", () => {
    const button = setup();
    fireEvent.click(button);
    expect(screen.getByRole("menu", { name: "Export" })).toBeInTheDocument();
    // A press outside closes the menu; one on its own button is the button's.
    fireEvent.pointerDown(button);
    fireEvent.click(button);
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(button);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens with Down, on the row asked for", () => {
    const button = setup({ initialKey: "z" });
    button.focus();
    fireEvent.keyDown(button, { key: "ArrowDown" });
    const row = screen.getByRole("menuitem", { name: "Second" });
    expect(row).toHaveFocus();
    expect(row).toHaveAccessibleDescription("What it is for");
    expect(row).toHaveTextContent("Last used");
    fireEvent.keyDown(row, { key: "Escape" });
    expect(button).toHaveFocus();
  });

  it("is named by its words when they are the name", () => {
    expect(setup({ nameFromContent: true })).toHaveAccessibleName("Go");
  });

  it("hangs from its right edge when told to", () => {
    const button = setup({ align: "end" });
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
      left: 500,
      right: 600,
      bottom: 40,
    } as DOMRect);
    fireEvent.click(button);
    // jsdom measures 0, so the card is taken at its minimum width, 224.
    expect(screen.getByRole("menu")).toHaveStyle({ left: "376px" });
  });
});
