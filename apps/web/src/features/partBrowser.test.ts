import { describe, expect, it } from "vitest";

import type { FeatureResponse } from "../api/parts";
import {
  featureRows,
  keptRows,
  matchesSearch,
  movableRows,
  movedRowOrder,
} from "./partBrowser";

/** A row of *type* that refers to the features in *uses*. */
function made(id: string, type: string, uses: string[] = []): FeatureResponse {
  return {
    id,
    name: id,
    part_id: "p",
    order_index: 0,
    created_at: "",
    updated_at: "",
    rolled_back: false,
    feature: {
      type,
      version: 1,
      params: { refs: uses.map((feature_id) => ({ feature_id })) },
    },
  } as unknown as FeatureResponse;
}

const shape = (features: FeatureResponse[], lastBuilt = features.length - 1) =>
  featureRows(features, lastBuilt).map((row) =>
    row.ownerId === null ? row.feature.id : `${row.ownerId}>${row.feature.id}`,
  );

describe("featureRows", () => {
  it("puts a sketch under the one feature that uses it", () => {
    expect(
      shape([
        made("s1", "sketch"),
        made("e1", "extrude", ["s1"]),
        made("s2", "sketch"),
        made("s3", "sketch_3d"),
        made("w1", "sweep", ["s2", "s3"]),
      ]),
    ).toEqual(["e1", "e1>s1", "w1", "w1>s2", "w1>s3"]);
  });

  it("keeps a sketch used twice, or not at all, on its own row in order", () => {
    const rows = featureRows(
      [
        made("s1", "sketch"),
        made("e1", "extrude", ["s1"]),
        made("e2", "extrude", ["s1"]),
        made("s2", "sketch"),
      ],
      3,
    );
    expect(rows.map((row) => [row.feature.id, row.users.length])).toEqual([
      ["s1", 2],
      ["e1", 0],
      ["e2", 0],
      ["s2", 0],
    ]);
  });

  it("does not put a sketch under another sketch", () => {
    expect(shape([made("s1", "sketch"), made("s2", "sketch", ["s1"])])).toEqual(
      ["s1", "s2"],
    );
  });

  it("does not hide a built sketch under a feature that is rolled back", () => {
    const features = [made("s1", "sketch"), made("e1", "extrude", ["s1"])];
    expect(shape(features, 0)).toEqual(["s1", "e1"]);
    // Both rolled back: together again.
    expect(shape(features, -1)).toEqual(["e1", "e1>s1"]);
  });
});

describe("movedRowOrder", () => {
  const features = [
    made("s1", "sketch"),
    made("e1", "extrude", ["s1"]),
    made("s2", "sketch"),
    made("f1", "fillet"),
    made("e2", "extrude", ["s2"]),
  ];
  const seats = movableRows(featureRows(features, 4));
  const move = (from: number, to: number) =>
    movedRowOrder(features, seats, from, to).map((f) => f.id);

  it("moves a feature with its sketch, and lands clear of the target's", () => {
    expect(seats.map((row) => row.feature.id)).toEqual(["e1", "f1", "e2"]);
    expect(move(2, 0)).toEqual(["s2", "e2", "s1", "e1", "f1"]);
    expect(move(0, 1)).toEqual(["s2", "f1", "s1", "e1", "e2"]);
    // The row's own sketch stood above the target; now both follow it.
    expect(move(1, 2)).toEqual(["s1", "e1", "s2", "e2", "f1"]);
  });

  it("never drops or repeats a feature", () => {
    for (let from = 0; from < 3; from += 1) {
      for (let to = 0; to < 3; to += 1) {
        expect(move(from, to).sort()).toEqual(["e1", "e2", "f1", "s1", "s2"]);
      }
    }
  });
});

describe("search", () => {
  it("wants every word, in any order, in the name or the kind", () => {
    expect(matchesSearch("bore INPUT", "Input shaft bore", "extrude")).toBe(
      true,
    );
    expect(matchesSearch("bore fillet", "Input shaft bore", "extrude")).toBe(
      false,
    );
  });

  it("keeps the feature a found sketch sits under, opened", () => {
    const rows = featureRows(
      [made("s1", "sketch"), made("e1", "extrude", ["s1"])],
      1,
    );
    const kept = keptRows(rows, (row) => row.feature.id === "s1");
    expect([...kept.ids].sort()).toEqual(["e1", "s1"]);
    expect([...kept.opened]).toEqual(["e1"]);
    expect(kept.count).toBe(1);
  });
});
