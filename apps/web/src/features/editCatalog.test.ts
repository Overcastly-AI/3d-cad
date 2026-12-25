import { describe, expect, it } from "vitest";

import type { FeatureResponse, FeatureTreeResponse } from "../api/parts";
import { partBodies } from "./bodies";
import { earlier, editCatalog, layersBefore } from "./editCatalog";
import { resolveDatumPlaneOptions } from "../sketch/plane";

function row(id: string, feature: unknown): FeatureResponse {
  return {
    id,
    name: id,
    part_id: "p",
    order_index: 0,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    rolled_back: false,
    feature: feature as FeatureResponse["feature"],
  };
}

const extrude = (id: string) =>
  row(id, {
    type: "extrude",
    version: 1,
    params: { operation: "add", merge: false },
  });
const plane = (id: string) =>
  row(id, {
    type: "datum",
    version: 1,
    params: { kind: "offset", plane: "XY", offset_mm: 5 },
  });

/** Two bodies, a combine that uses the second up, then a third body. */
const FEATURES = [
  extrude("a"),
  plane("p1"),
  extrude("b"),
  row("join", {
    type: "boolean",
    version: 1,
    params: {
      operation: "union",
      target: { kind: "feature", feature_id: "a" },
      tools: [{ kind: "feature", feature_id: "b" }],
    },
  }),
  plane("p2"),
  extrude("c"),
];

/** The tip as the kernel reports it: b went into a. */
const TIP = {
  bodies: partBodies(FEATURES, [
    { base_feature_id: "a" },
    { base_feature_id: "c" },
  ]),
  datumPlaneOptions: resolveDatumPlaneOptions(FEATURES),
};
const ids = (bodies: readonly { baseFeatureId: string }[]) =>
  bodies.map((body) => body.baseFeatureId);

describe("editCatalog", () => {
  it("offers the bodies before the combine, its used-up tool included", () => {
    const before = [
      { base_feature_id: "a" },
      { base_feature_id: "b" },
    ] as Parameters<typeof editCatalog>[3];
    const edit = editCatalog(TIP, FEATURES, "join", before, {});
    expect(ids(edit.bodies)).toEqual(["a", "b"]);
    expect(edit.datumPlaneOptions.map((o) => o.id)).toEqual(["p1"]);
    // Before the evaluation lands the tree is replayed up to the feature.
    expect(ids(editCatalog(TIP, FEATURES, "join", null, {}).bodies)).toEqual([
      "a",
      "b",
    ]);
  });

  it("offers the tip while creating", () => {
    const create = editCatalog(TIP, FEATURES, null, null, {});
    expect(create).toEqual({ ...TIP, before: null });
  });

  it("drops a picker's later options only while editing", () => {
    const { before } = editCatalog(TIP, FEATURES, "join", null, {});
    const options = [{ id: "a" }, { id: "c" }];
    expect(earlier(options, before)).toEqual([{ id: "a" }]);
    expect(earlier(options, null)).toEqual(options);
  });
});

describe("layersBefore", () => {
  const tree = { features: FEATURES } as unknown as FeatureTreeResponse;
  const layers = [
    { featureId: "a" },
    { featureId: "join" },
    { featureId: "c" },
  ];

  it("hides the later sketches while the body before a feature is drawn", () => {
    expect(layersBefore(layers, tree, "join").map((l) => l.featureId)).toEqual([
      "a",
      "join",
    ]);
    expect(layersBefore(layers, tree, null)).toBe(layers);
  });
});
