import { linearTrack } from "@loft/design";
import { describe, expect, it } from "vitest";

import { claimGaugeDigit } from "./gaugeDigits";
import {
  isUnread,
  isWrong,
  openedCell,
  revertTyped,
  trackInput,
  trackStep,
  trackTyped,
  typeText,
  withLengths,
} from "./gaugeText";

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
    expect(trackTyped(bare, "-.5")).toBe(-0.5);
    expect(trackTyped(bare, "30°")).toBe(30);
  });

  it("reads the whole of an angle's text, never the start of it", () => {
    expect(trackTyped(bare, "22 1/2")).toBe(22.5);
    expect(trackTyped(bare, "-22 1/2")).toBe(-22.5);
    expect(trackTyped(bare, "3/4")).toBe(0.75);
    for (const text of ["22 1/", "22-1/2", "22 mm", "1.2.3", "1/0", "2 3"]) {
      expect(trackTyped(bare, text), text).toBeNull();
    }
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

describe("what the owner holds follows the text in the cell", () => {
  const start = 100;
  /** Type *text* a key at a time and give back the owner's value. */
  const typed = (text: string, from = start) => {
    let value = from;
    const track = withLengths(bare, "mm");
    const target = {
      tagLabel: "D",
      value,
      onChange: (next: number) => {
        value = next;
      },
      track,
      min: 0.1,
      max: 1000,
    };
    let open = openedCell(0, target);
    for (let n = 1; n <= text.length; n += 1) {
      open = typeText(target, open, text.slice(0, n));
    }
    return { value: () => value, target, open };
  };

  it("takes a single digit", () => {
    expect(typed("5").value()).toBe(5);
  });

  it("goes back to where it opened when the text is no size", () => {
    // It kept the `1` that was readable on the way, and OK saved that.
    const { value, target, open } = typed("1-10/3");
    expect(value()).toBe(start);
    expect(isUnread(target.track, open.text)).toBe(true);
    expect(isWrong(target.track, open.text)).toBe(true);
    expect(isWrong(target.track, "1 10/")).toBe(false);
  });

  it("gives up what was typed, and leaves an untouched value alone", () => {
    const { value, target, open } = typed("57");
    revertTyped(target, open);
    expect(value()).toBe(start);
    const calls: number[] = [];
    const watched = { ...target, onChange: (n: number) => calls.push(n) };
    revertTyped(watched, openedCell(0, watched));
    typeText(watched, openedCell(0, watched), "/");
    expect(calls).toEqual([]);
  });
});
