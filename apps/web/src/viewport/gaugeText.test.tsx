import { linearTrack } from "@loft/design";
import { describe, expect, it } from "vitest";

import { claimGaugeDigit } from "./gaugeDigits";
import { trackStep, withLengths } from "./gaugeText";

const bare = linearTrack(
  {
    base: [0, 0, 0],
    dir: [0, 0, 1],
    radius: 1,
    arms: [
      [1, 0, 0],
      [0, 1, 0],
    ],
  },
  { min: 0.1, max: 1000, snap: 1, keyStep: 1, format: String },
);
const sixteenths = {
  kind: "fractions",
  denominator: 16,
  feet: false,
  places: "auto",
} as const;

describe("a gauge's text in an inch document", () => {
  const track = withLengths(bare, "in", sixteenths);

  it("shows the document's fraction, and the keys' step exactly", () => {
    const mm = 11.46875 * 25.4;
    expect(track.format(mm, { unitSuffix: false })).toBe(`~11 1/2"`);
    expect(trackStep(track, 0.254)).toBe("0.01 in");
  });
});

it("a gauge's cell opens only with a digit or a point, on its grip", () => {
  const grip = document.createElement("div");
  document.body.append(grip);
  const press = (key: string, on: HTMLElement = grip) => {
    const event = new KeyboardEvent("keydown", { key, cancelable: true });
    on.dispatchEvent(event);
    return claimGaugeDigit(event, grip);
  };
  expect(press("2")).toBe(true);
  expect(press(".")).toBe(true);
  expect(press(" ")).toBe(false);
  expect(press("2", document.body)).toBe(false);
  grip.remove();
});
