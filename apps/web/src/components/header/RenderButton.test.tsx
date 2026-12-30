import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { useRenderOpen } from "../../viewport/render/renderOpen";
import { RenderButton } from "./RenderButton";

it("opens Render while the model's 3D view is on screen, and not in a sketch", () => {
  render(<RenderButton />);
  const button = screen.getByRole("button", { name: /^Render/ });
  fireEvent.click(button);
  expect(useRenderOpen.getState().open).toBe(false);
  expect(button).toHaveAccessibleDescription("Finish the sketch first");
  act(() => useRenderOpen.setState({ offered: true }));
  fireEvent.click(button);
  expect(useRenderOpen.getState().open).toBe(true);
  expect(button).toHaveAttribute("aria-pressed", "true");
  act(() => useRenderOpen.setState({ offered: false, open: false }));
});
