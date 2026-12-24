/** Changing a laid-out sheet: what each gesture sends. */
import { describe, expect, it } from "vitest";

import type {
  ComposedSheet,
  ComposedView,
  DimensionResponse,
  SheetResponse,
  ViewResponse,
} from "../api/drawings";
import {
  type SheetFit,
  attachedTexts,
  canAlign,
  fitChoices,
  fitEdit,
  parseScale,
  placeEdits,
  resetEdits,
  scaleChoices,
  sheetScale,
  viewScales,
} from "./setup";

const one = { numerator: 1, denominator: 1 };
const half = { numerator: 1, denominator: 2 };

const view = (over: Partial<ViewResponse>): ViewResponse =>
  ({
    id: "v",
    projection: "front",
    scale: one,
    auto_place: true,
    ...over,
  }) as ViewResponse;
const sheet = (over: Partial<SheetResponse> = {}): SheetResponse =>
  ({ size: "A4", orientation: "landscape", ...over }) as SheetResponse;

describe("scales", () => {
  it("reads and offers them, a house's 1:48 included", () => {
    expect(parseScale("1:2")).toEqual(half);
    expect(parseScale("auto")).toBeNull();
    expect(parseScale("0:2")).toBeNull();
    const offered = scaleChoices({ numerator: 1, denominator: 48 });
    expect(offered[0]?.value).toBe("1:48");
    expect(scaleChoices(one)).toHaveLength(offered.length - 1);
  });

  it("takes the sheet's own, or the first view's on an older sheet", () => {
    const views = [view({ scale: half })];
    expect(sheetScale(sheet({ scale: one }), views)).toEqual(one);
    expect(sheetScale(sheet(), views)).toEqual(half);
    expect(viewScales([view({}), ...views], one)).toEqual({ "1": half });
  });
});

const composed = {
  height_mm: 210,
  views: [
    { projection: "front", anchor: { x_mm: 80, y_mm: 130 }, failed: false },
    { projection: "right", anchor: { x_mm: 180, y_mm: 130 }, failed: false },
  ],
} as ComposedSheet;
const quartet = [
  view({ id: "f", projection: "front" }),
  view({ id: "r", projection: "right" }),
];

describe("moving a view", () => {
  it("keeps the automatic views beside it where they are drawn", () => {
    expect(placeEdits("r", { x_mm: 200, y_mm: 80 }, quartet, composed)).toEqual(
      [
        { view_id: "r", auto_place: false, position: { x_mm: 200, y_mm: 80 } },
        { view_id: "f", auto_place: false, position: { x_mm: 80, y_mm: 80 } },
      ],
    );
  });

  it("returns one view, or with the front view all that is laid out round it", () => {
    const placed = quartet.map((v) => ({ ...v, auto_place: false }));
    expect(resetEdits("r", placed)).toEqual([
      { view_id: "r", auto_place: true },
    ]);
    expect(resetEdits("f", placed).map((e) => e.view_id)).toEqual(["f", "r"]);
  });
});

it("attaches a text stored as a point of the sheet to what it measures", () => {
  const dimension = (id: string, placement: object) =>
    ({ id, dimension: { type: "diameter", placement } }) as DimensionResponse;
  const drawn = [
    {
      dimensions: ["a", "b"].map((dimension_id) => ({
        kind: "measured",
        dimension_id,
        text_anchor: { x_mm: 50, y_mm: 60 },
      })),
    },
  ] as ComposedView[];
  expect(
    attachedTexts(
      [
        dimension("a", { offset_mm: 0, text_pos: { x_mm: 70, y_mm: 40 } }),
        dimension("b", { offset_mm: 0, text_offset: { x_mm: 1, y_mm: 1 } }),
      ],
      drawn,
    ),
  ).toEqual([{ dimension_id: "a", text_offset: { x_mm: 20, y_mm: -20 } }]);
});

describe("fits", () => {
  const fit = (over: Partial<SheetFit>): SheetFit => ({
    fits: false,
    by_size: null,
    by_scale: null,
    ...over,
  });
  it("offers the size and the scale, and says when the views move", () => {
    const choices = fitChoices(
      fit({
        by_size: { size: "A3", scale: one, relayout: true },
        by_scale: { size: "A4", scale: half, relayout: false },
      }),
      sheet(),
      one,
    );
    expect(choices.map((c) => c.label)).toEqual([
      "Use A3, views rearranged",
      "Use 1:2",
    ]);
    expect(fitEdit(choices[0]!.option, quartet).views).toHaveLength(2);
    expect(fitEdit(choices[1]!.option, quartet)).toEqual({
      size: "A4",
      scale: half,
    });
  });

  it("offers to rearrange the sheet it has once, and nothing when it fits", () => {
    const here = { size: "A4", scale: one } as const;
    expect(
      fitChoices(
        fit({
          by_size: { ...here, relayout: true },
          by_scale: { ...here, relayout: true },
        }),
        sheet(),
        one,
      ).map((c) => c.label),
    ).toEqual(["Rearrange the views"]);
    expect(
      fitChoices(
        fit({ fits: true, by_size: { ...here, relayout: false } }),
        sheet(),
        one,
      ),
    ).toEqual([]);
  });
});

it("aligns top and right with front, and a section with its parent", () => {
  const section = view({
    id: "s",
    projection: "section",
    section_params: {
      cut_line: { parent: "top" },
    } as ViewResponse["section_params"],
  });
  expect(canAlign(quartet[1]!, quartet)).toBe(true);
  expect(canAlign(quartet[0]!, quartet)).toBe(false);
  expect(canAlign(section, quartet)).toBe(false);
  expect(canAlign(section, [view({ projection: "top" })])).toBe(true);
});
