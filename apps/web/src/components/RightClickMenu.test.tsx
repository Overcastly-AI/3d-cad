/** The keyboard's way back out of a right-click menu. */
import { act, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import { RightClickMenu } from "./RightClickMenu";

describe("RightClickMenu", () => {
  it("gives the keyboard back to what it was opened from", () => {
    const page = (open: boolean) => (
      <StrictMode>
        <button type="button">Extrude1</button>
        {open ? (
          <RightClickMenu
            x={0}
            y={0}
            aria-label="Extrude1"
            sections={[
              {
                key: "edit",
                items: [{ key: "edit", label: "Edit", onSelect: vi.fn() }],
              },
            ]}
            onClose={vi.fn()}
          />
        ) : null}
      </StrictMode>
    );
    const view = render(page(false));
    act(() => screen.getByRole("button").focus());
    view.rerender(page(true));
    expect(screen.getByRole("menuitem")).toHaveFocus();
    view.rerender(page(false));
    expect(screen.getByRole("button")).toHaveFocus();
  });
});
