// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PickChips } from "./PickChips";

afterEach(cleanup);

const CHIPS = [
  { key: "a", label: "Line 20 mm" },
  { key: "b", label: "Arc 31.4 mm" },
];

describe("PickChips", () => {
  it("lists one removable chip per pick", () => {
    const onRemove = vi.fn();
    render(
      <PickChips
        label="Picked edges"
        chips={CHIPS}
        onRemove={onRemove}
        data-testid="chips"
      />,
    );
    expect(screen.getByRole("list", { name: "Picked edges" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Remove Arc 31.4 mm" }));
    expect(onRemove).toHaveBeenCalledWith("b");
  });

  it("names the hovered or focused chip, and clears it on leave", () => {
    const onHover = vi.fn();
    render(
      <PickChips
        label="Picked edges"
        chips={CHIPS}
        onRemove={() => {}}
        onHover={onHover}
        data-testid="chips"
      />,
    );
    const chip = screen.getByTestId("chips-0");
    fireEvent.pointerEnter(chip);
    expect(onHover).toHaveBeenLastCalledWith("a");
    fireEvent.pointerLeave(chip);
    expect(onHover).toHaveBeenLastCalledWith(null);
    fireEvent.focus(chip);
    expect(onHover).toHaveBeenLastCalledWith("a");
  });

  it("renders nothing with no picks", () => {
    const { container } = render(
      <PickChips label="Picked edges" chips={[]} onRemove={() => {}} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
