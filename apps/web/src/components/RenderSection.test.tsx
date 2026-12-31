import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { useRenderOpen } from "../viewport/render/renderOpen";
import { RenderSection } from "./RenderSection";

it("makes a picture while the model's 3D view is on screen, and not in a sketch", () => {
  render(<RenderSection />);
  const start = () => screen.getByRole("button", { name: "Render this view" });
  fireEvent.click(start());
  expect(useRenderOpen.getState().open).toBe(false);
  expect(start()).toHaveAccessibleDescription("Finish the sketch first");
  act(() => useRenderOpen.setState({ offered: true }));
  fireEvent.click(screen.getByRole("button", { name: "4K" }));
  expect(useRenderOpen.getState().size).toBe("uhd");
  fireEvent.click(start());
  expect(useRenderOpen.getState().open).toBe(true);
  // The picture's controls take the button's place, and the focus.
  expect(screen.queryByRole("button", { name: "Render this view" })).toBeNull();
  expect(screen.getByRole("group", { name: "Picture" })).toHaveFocus();
  act(() => useRenderOpen.setState({ open: false }));
  expect(start()).toHaveFocus();
  act(() => useRenderOpen.setState({ offered: false, size: "screen" }));
});
