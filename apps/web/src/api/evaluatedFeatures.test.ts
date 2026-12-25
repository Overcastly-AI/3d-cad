import { describe, expect, it } from "vitest";

import { evaluatedFeatures } from "./evaluatedFeatures";
import type { FeatureResponse } from "./partTypes";

const sketch = {
  type: "sketch",
  version: 1,
  params: {
    plane: { kind: "datum_plane", plane: "XY" },
    entities: [],
    constraints: [],
  },
} as const;

function row(id: string, feature: unknown): FeatureResponse {
  return {
    id,
    part_id: "p",
    order_index: 0,
    name: id,
    feature,
    rolled_back: false,
    created_at: "",
    updated_at: "",
  } as FeatureResponse;
}

describe("evaluatedFeatures", () => {
  it("sends base features as they are", () => {
    expect(evaluatedFeatures([row("a", sketch)])).toEqual([
      { id: "a", feature: sketch },
    ]);
  });

  it("sends a custom feature's stored members, under their ids", () => {
    const custom = {
      type: "custom",
      version: 1,
      suppressed: true,
      params: {
        plugin_id: "loft.twisted_prism",
        plugin_version: "1.0.0",
        inputs: {},
        expansion: [{ role: "path", index: 0, id: "m0", feature: sketch }],
      },
    };
    expect(evaluatedFeatures([row("c", custom)])).toEqual([
      { id: "m0", feature: { ...sketch, suppressed: true } },
    ]);
  });

  it("says what a copy's faces were first named with", () => {
    const copy = { ...row("a", sketch), naming_ids: { a: "first" } };
    expect(evaluatedFeatures([copy])).toEqual([
      { id: "a", feature: sketch, naming_id: "first" },
    ]);
    const custom = {
      type: "custom",
      version: 1,
      params: {
        plugin_id: "loft.twisted_prism",
        plugin_version: "1.0.0",
        inputs: {},
        expansion: [
          { role: "path", index: 0, id: "m0", feature: sketch },
          { role: "path", index: 1, id: "m1", feature: sketch },
        ],
      },
    };
    const members = { ...row("c", custom), naming_ids: { m0: "first" } };
    expect(
      evaluatedFeatures([members]).map((entry) => [entry.id, entry.naming_id]),
    ).toEqual([
      ["m0", "first"],
      ["m1", undefined],
    ]);
  });
});
