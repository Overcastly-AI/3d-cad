import { describe, expect, it } from "vitest";

import type {
  AnnotationResponse,
  ComposedNote,
  ComposedSheet,
} from "../api/drawings";
import { dimensionUnder, noteIds } from "./menuTarget";

const value = (id: string, x: number, y: number, angle = 0) => ({
  kind: "measured",
  dimension_id: id,
  text: { x, y, angle, value: "40" },
});

const sheet = (...dimensions: ReturnType<typeof value>[]) =>
  ({ views: [{ dimensions }] }) as unknown as ComposedSheet;

describe("dimensionUnder", () => {
  it("takes the value under the point, and nothing away from every value", () => {
    const two = sheet(value("a", 20, 20), value("b", 60, 20));
    expect(dimensionUnder({ x: 60, y: 20 }, two, null)).toBe("b");
    expect(dimensionUnder({ x: 40, y: 20 }, two, null)).toBeNull();
  });

  it("takes the nearer of two, even when the other is selected", () => {
    const two = sheet(value("a", 20, 20), value("b", 20, 26));
    expect(dimensionUnder({ x: 20, y: 26 }, two, "a")).toBe("b");
  });

  it("gives a tie to the selected one, whichever was drawn first", () => {
    const two = sheet(value("a", 20, 20), value("b", 20, 20));
    expect(dimensionUnder({ x: 20, y: 20 }, two, "b")).toBe("b");
    expect(dimensionUnder({ x: 20, y: 20 }, two, "a")).toBe("a");
  });

  it("reads a value that runs up the page along its own direction", () => {
    const long = { ...value("a", 20, 20, -90) };
    long.text.value = "123456789012";
    expect(dimensionUnder({ x: 20, y: 30 }, sheet(long), null)).toBe("a");
    expect(dimensionUnder({ x: 30, y: 20 }, sheet(long), null)).toBeNull();
  });
});

describe("noteIds", () => {
  const printed = (text: string, x: number): ComposedNote =>
    ({ text, x, y: 10 }) as ComposedNote;
  const stored = (id: string, text: string, x: number) =>
    ({
      id,
      annotation: { text, position: { x_mm: x, y_mm: 10 } },
    }) as AnnotationResponse;

  it("matches by text and place, not by order", () => {
    expect(
      noteIds(
        [printed("SAME", 5), printed("SAME", 9)],
        [stored("late", "SAME", 9), stored("early", "SAME", 5)],
      ),
    ).toEqual(["early", "late"]);
  });

  it("gives two notes printed on one another different ids", () => {
    expect(
      noteIds(
        [printed("SAME", 5), printed("SAME", 5)],
        [stored("one", "SAME", 5), stored("two", "SAME", 5)],
      ),
    ).toEqual(["one", "two"]);
  });

  it("leaves a note the sheet adds itself without one", () => {
    expect(noteIds([printed("NOT COMPLETE", 5)], [])).toEqual([null]);
  });
});
