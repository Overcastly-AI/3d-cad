/** Face appearances (APPEARANCE-PER-FACE), the pure half. */
import { describe, expect, it } from "vitest";

import type { AppearanceFace, FaceAppearance } from "../api/parts";
import { appearanceTint, customChoice, finishChoice } from "./appearances";
import {
  faceAppearanceOf,
  hiddenFaceColours,
  placedTints,
  sameFaceAppearances,
  togglePicked,
  winningEntries,
  withFaceAppearance,
} from "./faceAppearances";

const BODY = "00000000-0000-0000-0000-000000000002";
const OTHER_BODY = "00000000-0000-0000-0000-00000000000b";
const reference = (name: string, body = BODY): AppearanceFace => ({
  base_feature_id: body,
  topo_name: name,
});
/** Five faces: the two pieces of a face a slot has cut (one name with a digest
 * of its neighbours), two sides, and one nothing tells from another. */
const REFS = [
  { ...reference("f:end/aa"), digests: { aa: '["f:side"]' } },
  reference("f:end/bb"),
  reference("f:side"),
  reference("g:side"),
  null,
];
const RED = customChoice("#c0392b")!;
const BLUE = customChoice("#1f6feb")!;
const entry = (name: string, look = RED): FaceAppearance => ({
  ...reference(name),
  ...look,
});
const shown = (...faces: number[]) => ({ state: "shown" as const, faces });

describe("withFaceAppearance", () => {
  it("adds, replaces and clears a face's own colour", () => {
    const one = withFaceAppearance([], [], REFS, [2], RED);
    expect(one).toEqual([{ ...REFS[2], ...RED }]);
    const two = withFaceAppearance(one, [shown(2)], REFS, [2, 3], BLUE);
    expect(two).toEqual([
      { ...REFS[2], ...BLUE },
      { ...REFS[3], ...BLUE },
    ]);
    expect(
      withFaceAppearance(two, [shown(2), shown(3)], REFS, [2, 3], null),
    ).toEqual([]);
  });

  it("keeps two bodies' faces of one name apart", () => {
    const refs = [reference("cut:end"), reference("cut:end", OTHER_BODY)];
    const one = withFaceAppearance([], [], refs, [0], RED);
    expect(one).toEqual([{ ...refs[0], ...RED }]);
    const shown = [{ state: "shown" as const, faces: [0] }];
    expect(withFaceAppearance(one, shown, refs, [1], BLUE)).toEqual([
      { ...refs[0], ...RED },
      { ...refs[1], ...BLUE },
    ]);
  });

  it("puts no colour on a face nothing tells from another", () => {
    expect(withFaceAppearance([], [], REFS, [4], RED)).toEqual([]);
  });

  it("leaves the other piece of a split face its colour", () => {
    const stored = [entry("f:end")];
    expect(withFaceAppearance(stored, [shown(0, 1)], REFS, [0], BLUE)).toEqual([
      { ...REFS[1], ...RED },
      { ...REFS[0], ...BLUE },
    ]);
    expect(withFaceAppearance(stored, [shown(0, 1)], REFS, [0], null)).toEqual([
      { ...REFS[1], ...RED },
    ]);
    expect(
      withFaceAppearance(stored, [shown(0, 1)], REFS, [0, 1], null),
    ).toEqual([]);
  });

  it("does not bring back a colour that another covers", () => {
    // The whole face is red and one piece is blue over it: clearing the other
    // piece leaves the blue one blue.
    const stored = [entry("f:end"), entry("f:end/aa", BLUE)];
    expect(
      withFaceAppearance(stored, [shown(0, 1), shown(0)], REFS, [1], null),
    ).toEqual([entry("f:end/aa", BLUE)]);
  });

  it("keeps a colour whose face is not in the part now", () => {
    const lost = entry("gone:end", BLUE);
    expect(
      withFaceAppearance(
        [lost],
        [{ state: "gone", faces: [] }],
        REFS,
        [2],
        RED,
      ),
    ).toEqual([lost, { ...REFS[2], ...RED }]);
  });
});

it("reads each face's own appearance, the smallest entry first", () => {
  const stored = [entry("f:end/aa", BLUE), entry("f:end")];
  const winners = winningEntries([shown(0), shown(0, 1)]);
  expect(faceAppearanceOf(stored, winners, 0)).toEqual(BLUE);
  expect(faceAppearanceOf(stored, winners, 1)).toEqual(RED);
  expect(faceAppearanceOf(stored, winners, 2)).toBeNull();
});

it("tints only the coloured faces", () => {
  expect(
    placedTints({ palette: ["#c0392b"], face_colors: [null, 0, null] }),
  ).toEqual(new Map([[1, appearanceTint("#c0392b")]]));
});

it("compares what is stored, whatever the order", () => {
  const a = [entry("a"), entry("b", finishChoice("steel"))];
  expect(sameFaceAppearances(a, [...a].reverse())).toBe(true);
  expect(sameFaceAppearances(a, [entry("a"), entry("b")])).toBe(false);
  expect(sameFaceAppearances(a, a.slice(1))).toBe(false);
});

it("says in words why a colour is not shown", () => {
  const notes = hiddenFaceColours([
    shown(1),
    { state: "gone", faces: [] },
    { state: "ambiguous", faces: [] },
    { state: "ambiguous", faces: [] },
  ]);
  expect(notes).toEqual([
    {
      text: "1 coloured face is no longer in the part. Its colour is kept but not shown.",
      indices: [1],
    },
    {
      text: "2 coloured faces could each now be any of several faces. Their colours are kept but not shown.",
      indices: [2, 3],
    },
  ]);
});

it("toggles a picked face", () => {
  expect(togglePicked([1], 2)).toEqual([1, 2]);
  expect(togglePicked([1, 2], 1)).toEqual([2]);
});
