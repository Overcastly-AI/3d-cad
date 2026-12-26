import { describe, expect, it } from "vitest";

import type { DrawingTreeResponse } from "../api/drawings";
import { dimensionRemoval, sheetEditOf, viewRemoval } from "./editOf";

const tree = (
  view: object | null,
  sheet: object = {},
  suffix = "",
): DrawingTreeResponse =>
  ({
    doc_version: 1,
    sheets: [
      {
        sheet: { id: "s", size: "A3", orientation: "landscape", ...sheet },
        views: view === null ? [] : [{ id: "v", ...view }],
        dimensions: [{ id: "d", view_id: "v", dimension: { suffix } }],
        annotations: [],
      },
    ],
  }) as unknown as DrawingTreeResponse;

const half = { numerator: 1, denominator: 2 };

describe("what a drawing edit replaces", () => {
  it("is the fields it sets, not the rest of the sheet or view", () => {
    const size = sheetEditOf("s", { size: "A2" });
    const was = tree({ scale: half });
    expect(size.of(tree({ scale: null }))).toEqual(size.of(was));
    expect(size.of(tree(null, { orientation: "portrait" }))).toEqual(
      size.of(was),
    );
    expect(size.of(tree(null, { size: "A4" }))).not.toEqual(size.of(was));
    expect(size.done(was)).toBe(false);
    expect(size.done(tree(null, { size: "A2" }))).toBe(true);
  });

  it("is the view's own setting, and gone with the view", () => {
    const scale = sheetEditOf("s", {
      views: [{ view_id: "v", scale: half }],
    });
    const was = tree({ scale: null, aligned: true });
    expect(scale.of(tree({ scale: null, aligned: false }))).toEqual(
      scale.of(was),
    );
    expect(scale.done(tree({ scale: half }))).toBe(true);
    expect(scale.done(tree(null))).toBe(false);
  });

  it("is all of what is deleted, a view's dimensions with it", () => {
    const was = tree({ scale: null });
    const view = viewRemoval("v");
    expect(view.of(tree({ scale: null }, {}, "TYP"))).not.toEqual(view.of(was));
    expect(view.done(was)).toBe(false);
    expect(view.done(tree(null))).toBe(true);
    const dimension = dimensionRemoval("d");
    expect(dimension.of(tree(null, {}, "TYP"))).not.toEqual(dimension.of(was));
  });
});
