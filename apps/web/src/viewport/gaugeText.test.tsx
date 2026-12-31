import { linearTrack } from "@loft/design";

import { claimGaugeDigit } from "./gaugeDigits";
import { describe, expect, it } from "vitest";

import { trackInput, trackStep, trackTyped, withLengths } from "./gaugeText";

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

  it("reads a typed number as inches, and a fraction whole", () => {
    // It read `2` as 2 mm and `11 15/32` as 11 mm, under a tag that said in.
    expect(trackTyped(track, "2")).toBeCloseTo(50.8, 9);
    expect(trackTyped(track, "11 15/32")).toBeCloseTo(11.46875 * 25.4, 9);
    expect(trackTyped(track, "11 15/")).toBeNull();
    expect(track.length?.echo("11 15/32")).toBe("= 11.46875 in");
  });

  it("shows the document's fraction and opens on the full number", () => {
    const mm = 11.46875 * 25.4;
    expect(track.format(mm, { unitSuffix: false })).toBe(`~11 1/2"`);
    expect(trackInput(track, mm)).toBe("11.46875");
    expect(trackStep(track, 0.254)).toBe("0.01 in");
  });

  it("leaves a count or an angle as it was", () => {
    expect(trackTyped(bare, "12")).toBe(12);
    expect(trackTyped(bare, "-")).toBeNull();
  });
});

describe("keys typed before the caret reaches an open cell", () => {
  const grip = document.createElement("div");
  document.body.append(grip);
  const press = (key: string, open: boolean) => {
    const event = new KeyboardEvent("keydown", { key, cancelable: true });
    grip.dispatchEvent(event);
    return claimGaugeDigit(event, grip, open);
  };
  it("take the space and slash of a fraction too", () => {
    for (const key of ["2", " ", "/", '"', "-"]) {
      expect(press(key, true), key).toBe(true);
    }
    expect(press("Enter", true)).toBe(false);
  });
  it("open a cell only with a digit", () => {
    expect(press("2", false)).toBe(true);
    expect(press(" ", false)).toBe(false);
  });
});
