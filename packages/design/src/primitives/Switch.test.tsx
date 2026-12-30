// @vitest-environment jsdom
/** Switch primitive: role="switch", an accurate aria-checked, the NEXT state. */
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Switch } from "./Switch";

afterEach(cleanup);

describe("Switch", () => {
  it("says its name and state, and reports the next one", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <Switch label="Cabinets" checked={false} onChange={onChange} />,
    );
    const control = screen.getByRole("switch", { name: "Cabinets" });
    expect(control).toHaveAttribute("aria-checked", "false");
    fireEvent.click(control);
    expect(onChange).toHaveBeenLastCalledWith(true);

    rerender(<Switch label="Cabinets" checked onChange={onChange} />);
    expect(control).toHaveAttribute("aria-checked", "true");
    fireEvent.click(control);
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it("does nothing while disabled", () => {
    const onChange = vi.fn();
    render(
      <Switch label="Cabinets" checked={false} onChange={onChange} disabled />,
    );
    fireEvent.click(screen.getByRole("switch"));
    expect(onChange).not.toHaveBeenCalled();
  });
});
