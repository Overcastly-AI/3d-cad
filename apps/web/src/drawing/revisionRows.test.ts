import { describe, expect, it } from "vitest";

import type { Revision } from "./release";
import { followCell, type RevisionTable } from "./revisionRows";

const row = (revision: string, description = "", date = "2026-12-24") =>
  ({ revision, description, date, by: "RM" }) as Revision;
const A = row("A", "first");
const B = row("B", "second");
const C = row("C", "third");
const table = (
  rows: Revision[],
  saves: [string, string, number][] = [],
): RevisionTable => ({
  sheetId: "s",
  rows,
  saves: saves.map(([key, text, version]) => ({
    key,
    save: { text, version },
  })),
});
const B_TEXT = "revision:1:description";

describe("following an open revision cell", () => {
  it("goes with its row when another is removed or added", () => {
    expect(followCell(B_TEXT, table([A, B, C]), [B, C])).toBe(
      "revision:0:description",
    );
    // As many rows as before, but not the same ones.
    expect(followCell(B_TEXT, table([A, B]), [B, C])).toBe(
      "revision:0:description",
    );
    expect(followCell(B_TEXT, table([A, B]), [A, B, C])).toBe(B_TEXT);
  });

  it("is lost with its row, even when another takes its letter", () => {
    expect(followCell(B_TEXT, table([A, B]), [A])).toBeNull();
    expect(
      followCell(B_TEXT, table([A, B]), [A, row("B", "another")]),
    ).toBeNull();
  });

  it("knows the row after text was typed in it", () => {
    const typed = table([A, B], [["revision:1:date", "2026-12-21", 2]]);
    const now = row("B", "second", "2026-12-21");
    expect(followCell(B_TEXT, typed, [now])).toBe("revision:0:description");
    // Undone again.
    expect(followCell(B_TEXT, typed, [B])).toBe("revision:0:description");
    for (const version of [0, Infinity]) {
      const other = table([A, B], [["revision:1:date", "2026-12-21", version]]);
      expect(followCell(B_TEXT, other, [now])).toBeNull();
    }
  });

  it("does not choose between rows that say the same", () => {
    expect(followCell(B_TEXT, table([B, B]), [B])).toBeNull();
    expect(followCell(B_TEXT, table([A, B]), [B, B, C])).toBeNull();
    expect(followCell(B_TEXT, table([B, B]), [B, B])).toBe(B_TEXT);
  });

  it("leaves a title block cell alone", () => {
    expect(followCell("part_number", table([A]), [])).toBe("part_number");
  });
});
