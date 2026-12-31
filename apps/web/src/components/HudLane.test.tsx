import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { HudLane, HudSeat } from "./HudLane";

it("stacks the notes in one lane, wherever they are drawn", () => {
  render(
    <>
      <section data-testid="elsewhere">
        <HudSeat at="hint">Move the view</HudSeat>
        <HudSeat at="design">Back to the whole design</HudSeat>
      </section>
      <HudLane />
    </>,
  );
  const lane = screen.getByTestId("hud-lane");
  expect(lane).toContainElement(screen.getByText("Move the view"));
  expect(screen.getByTestId("elsewhere")).toBeEmptyDOMElement();
  // The way back sits lowest, and nothing is placed on top of another.
  expect(screen.getByText("Back to the whole design").style.order).toBe("0");
  expect(screen.getByText("Move the view").style.order).toBe("3");
  expect(screen.getByText("Move the view").className).not.toContain("absolute");
});

it("takes the spot itself where a page has no lane", () => {
  render(<HudSeat at="measure">Measurement</HudSeat>);
  expect(screen.getByText("Measurement").className).toContain("absolute");
});
