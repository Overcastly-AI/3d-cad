import { describe, expect, it } from "vitest";

import type { SheetResponse } from "../api/drawings";
import {
  cellEdit,
  cellTarget,
  generalDraft,
  generalFromDraft,
  nextRevision,
} from "./release";

const sheet = (extra: Partial<SheetResponse> = {}): SheetResponse =>
  ({ id: "s", title_block: null, ...extra }) as SheetResponse;

describe("editing a cell in place", () => {
  it("finds a revision that moved since its cell was opened", () => {
    const row = (revision: string) => ({
      revision,
      description: "",
      date: "2026-12-24",
      by: "",
    });
    const seen = [row("A"), row("B")];
    const now = { revisions: [row("B")] } as unknown as Parameters<
      typeof cellEdit
    >[0];
    expect(cellEdit(now, "revision:1:date", "2026-12-21", seen)).toEqual({
      revisions: [{ ...row("B"), date: "2026-12-21" }],
    });
    // Never the row that took its place, and never silently.
    expect(() => cellEdit(now, "revision:0:date", "2026-12-21", seen)).toThrow(
      /no longer in the table/,
    );
  });

  it("names what each cell edits, and nothing for a derived one", () => {
    expect(cellTarget("part_number")).toMatchObject({ kind: "title" });
    expect(cellTarget("revision")).toMatchObject({ kind: "title" });
    expect(cellTarget("revision:1:by")).toMatchObject({
      kind: "revision",
      row: 1,
      max: 40,
    });
    for (const derived of ["scale", "size", "sheet", "projection"]) {
      expect(cellTarget(derived)).toBeNull();
    }
  });

  it("keeps the other fields, and turns the short block to the full one", () => {
    const old = sheet({
      title_block: { title: "Plate", author: "RM", date: null, notes: null },
    });
    expect(cellEdit(old, "part_number", " LB-7 ")).toEqual({
      title_block: {
        title: "Plate",
        author: "RM",
        date: null,
        notes: null,
        format: "full",
        part_number: "LB-7",
      },
    });
  });

  it("sends nothing for an unchanged cell", () => {
    expect(cellEdit(sheet(), "finish", "  ")).toBeNull();
    const rows = [{ revision: "A", description: "First", date: "", by: "" }];
    const revised = sheet({ revisions: rows });
    expect(cellEdit(revised, "revision:0:description", "First")).toBeNull();
    expect(cellEdit(revised, "revision:4:description", "x")).toBeNull();
  });

  it("edits one revision row and leaves the rest", () => {
    const rows = [
      { revision: "A", description: "First", date: "", by: "" },
      { revision: "B", description: "", date: "", by: "" },
    ];
    expect(
      cellEdit(sheet({ revisions: rows }), "revision:1:description", "Bore 10"),
    ).toEqual({ revisions: [rows[0], { ...rows[1], description: "Bore 10" }] });
  });
});

describe("the next revision", () => {
  const after = (revision: string) =>
    nextRevision([{ revision, description: "", date: "", by: "" }]);

  it("skips the letters that read as digits", () => {
    expect(nextRevision([])).toBe("A");
    expect(after("A")).toBe("B");
    expect(after("H")).toBe("J");
    expect(after("N")).toBe("P");
    expect(after("Y")).toBe("AA");
    expect(after("AY")).toBe("BA");
  });

  it("goes on in numbers, and offers nothing it cannot follow", () => {
    expect(after("09")).toBe("10");
    expect(after("3")).toBe("4");
    expect(after("P1-x")).toBe("");
  });
});

describe("the general tolerance form", () => {
  it("states nothing until the user chooses", () => {
    expect(generalFromDraft(generalDraft(null, "mm"))).toEqual({
      tolerance: null,
    });
    const iso = { ...generalDraft(null, "mm"), type: "iso2768" as const };
    expect(generalFromDraft(iso)).toHaveProperty("message");
    const places = {
      ...generalDraft(null, "in"),
      type: "decimal_places" as const,
    };
    expect(generalFromDraft(places)).toHaveProperty("message");
  });

  it("round-trips each kind", () => {
    const kinds = [
      { type: "iso2768", linear: "m", geometric: "K" },
      { type: "iso2768", linear: "f", geometric: null },
      {
        type: "decimal_places",
        unit: "in",
        rows: [
          { places: 2, plus_minus: 0.01 },
          { places: 3, plus_minus: 0.005 },
        ],
        angle_deg: 0.5,
      },
      { type: "text", text: "AS CAST" },
    ] as const;
    for (const tolerance of kinds) {
      expect(
        generalFromDraft(
          generalDraft(structuredClone(tolerance) as never, "mm"),
        ),
      ).toEqual({ tolerance });
    }
  });

  it("refuses a value that is not above 0", () => {
    const draft = {
      ...generalDraft(null, "in"),
      type: "decimal_places" as const,
      places: { "2": "-.01" },
    };
    expect(generalFromDraft(draft)).toHaveProperty("message");
  });
});
