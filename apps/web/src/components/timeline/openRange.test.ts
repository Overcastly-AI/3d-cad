import { describe, expect, it } from "vitest";

import type { FeatureResponse } from "../../api/parts";
import { featureRows, movableRows } from "../../features/partBrowser";
import { openRange } from "./openRange";

/** A feature that refers to *uses*. */
const step = (id: string, type: string, ...uses: string[]) =>
  ({
    id,
    name: id,
    feature: {
      type,
      version: 1,
      params: { refs: uses.map((feature_id) => ({ feature_id })) },
    },
  }) as unknown as FeatureResponse;

const rowsOf = (...features: FeatureResponse[]) =>
  movableRows(featureRows(features, features.length - 1));

describe("openRange", () => {
  it("is everywhere for a step nothing is tied to", () => {
    const rows = rowsOf(
      step("a", "fillet"),
      step("b", "fillet"),
      step("c", "fillet"),
    );
    expect(openRange(rows, 1)).toEqual({ first: 0, last: 2 });
  });

  it("stops at what the step needs and at what needs it", () => {
    const rows = rowsOf(
      step("a", "fillet"),
      step("plane", "datum"),
      step("b", "fillet"),
      step("mid", "extrude", "plane"),
      step("c", "fillet"),
      step("hole", "hole", "mid"),
    );
    expect(openRange(rows, 3)).toEqual({ first: 2, last: 4 });
  });

  it("counts the sketch under a step as the step", () => {
    const rows = rowsOf(
      step("plane", "datum"),
      step("a", "fillet"),
      step("sketch", "sketch", "plane"),
      step("boss", "extrude", "sketch"),
    );
    expect(rows).toHaveLength(3);
    expect(openRange(rows, 2)).toEqual({ first: 1, last: 2 });
    expect(openRange(rows, 0)).toEqual({ first: 0, last: 1 });
  });
});
