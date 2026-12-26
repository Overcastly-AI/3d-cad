import { describe, expect, it } from "vitest";

import type {
  AnnotationResponse,
  ComposedNote,
  ComposedSheet,
} from "../api/drawings";
import { dimensionUnder, noteIds } from "./menuTarget";
import { oneLine, printedText } from "./noteText";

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
    expect(dimensionUnder({ x: 60, y: 20 }, two)).toBe("b");
    expect(dimensionUnder({ x: 40, y: 20 }, two)).toBeNull();
  });

  it("takes the nearer of two, whichever was drawn last", () => {
    const two = sheet(value("a", 20, 20), value("b", 20, 26));
    expect(dimensionUnder({ x: 20, y: 26 }, two)).toBe("b");
    expect(dimensionUnder({ x: 20, y: 20 }, two)).toBe("a");
  });

  it("gives a tie to the one drawn last, which a left press takes", () => {
    const at = { x: 20, y: 20 };
    const [a, b] = [value("a", 20, 20), value("b", 20, 20)];
    expect(dimensionUnder(at, sheet(a, b))).toBe("b");
    expect(dimensionUnder(at, sheet(b, a))).toBe("a");
  });

  it("reads a value that runs up the page along its own direction", () => {
    const long = { ...value("a", 20, 20, -90) };
    long.text.value = "123456789012";
    expect(dimensionUnder({ x: 20, y: 30 }, sheet(long))).toBe("a");
    expect(dimensionUnder({ x: 30, y: 20 }, sheet(long))).toBeNull();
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

  it.each([
    ["two lines", "BREAK\r\nEDGES", "BREAK  EDGES"],
    ["a decomposed accent", "CAFE\u0301", "CAF\u00c9"],
    ["an invisible character", "DE\u200bBURR\ufeff", "DEBURR"],
    ["a tab and a control character", "A\tB\u0007", "A B"],
    ["a character only the printer knows to drop", "A\u{e0fff}", "A?"],
  ])("finds a note stored with %s", (_, text, on) => {
    expect(noteIds([printed(on, 5)], [stored("n", text, 5)])).toEqual(["n"]);
    // Beside another in the very same place, whichever comes first.
    const other = stored("other", "OTHER", 5);
    if (on === "A?") return;
    expect(printedText(text)).toBe(on);
    expect(
      noteIds(
        [printed(on, 5), printed("OTHER", 5)],
        [other, stored("n", text, 5)],
      ),
    ).toEqual(["n", "other"]);
  });

  it("leaves a note the sheet adds itself without one", () => {
    expect(noteIds([printed("NOT COMPLETE", 5)], [])).toEqual([null]);
  });
});

it("stores a pasted note as one line", () => {
  expect(oneLine(" BREAK \r\n EDGES\n\nALL\u2028ROUND\n")).toBe(
    "BREAK EDGES ALL ROUND",
  );
  expect(oneLine("TWO  SPACES")).toBe("TWO  SPACES");
});
