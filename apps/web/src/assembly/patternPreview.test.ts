import { describe, expect, it } from "vitest";

import type {
  EvaluateAssemblyRequest,
  EvaluateAssemblyResult,
} from "../api/assemblies";
import type { ComponentPattern } from "../api/patterns";
import type { SceneInstance } from "../viewport/AssemblyScene";
import type { InstanceGeometry } from "../viewport/useInstanceGeometries";
import {
  patternPreviewRequest,
  patternStateOf,
  PREVIEW_PATTERN_ID,
  previewedCopies,
} from "./patternPreview";
import { withoutPattern } from "./sceneInstances";

const linear = (spacing: number): ComponentPattern => ({
  type: "linear",
  seed_instance_ids: ["bolt"],
  direction: { kind: "origin_axis", axis: "x" },
  flip: false,
  count: 3,
  spacing_mm: spacing,
});

const BASE = {
  assembly_id: "asm",
  version: 4,
  instances: [],
  mates: [],
  patterns: [
    { pattern_id: "p1", order_index: 0, pattern: linear(10) },
    { pattern_id: "p2", order_index: 3, pattern: linear(20) },
  ],
} as unknown as EvaluateAssemblyRequest;

const at = (x: number) => ({
  position: { x, y: 0, z: 0 },
  orientation: { w: 1, x: 0, y: 0, z: 0 },
});

describe("patternPreviewRequest", () => {
  it("adds a new pattern after the stored ones, under an id of its own", () => {
    const next = patternPreviewRequest(BASE, linear(5), null).patterns ?? [];
    expect(next.map((p) => p.pattern_id)).toEqual([
      "p1",
      "p2",
      PREVIEW_PATTERN_ID,
    ]);
    expect(next[2]?.order_index).toBe(4);
    expect(BASE.patterns).toHaveLength(2);
  });

  it("puts an edited pattern in its own place", () => {
    const next = patternPreviewRequest(BASE, linear(5), "p1").patterns ?? [];
    expect(next.map((p) => [p.pattern_id, p.order_index])).toEqual([
      ["p1", 0],
      ["p2", 3],
    ]);
    expect(next[0]?.pattern).toEqual(linear(5));
  });
});

describe("the preview's answer", () => {
  const solved = {
    instances: [
      { instance_id: "bolt", placement: at(0), part_mesh_glb_id: "m" },
      {
        instance_id: "c1",
        placement: at(5),
        part_mesh_glb_id: "m",
        pattern: { pattern_id: "p1", seed_instance_id: "bolt", index: 1 },
      },
      {
        instance_id: "c2",
        placement: at(9),
        part_mesh_glb_id: "m",
        pattern: { pattern_id: "p2", seed_instance_id: "bolt", index: 1 },
      },
    ],
    pattern_states: [
      { pattern_id: "p1", count: 2 },
      { pattern_id: "p2", count: 0, error_code: "x", error_message: "No." },
    ],
  } as unknown as EvaluateAssemblyResult;
  const mesh = {} as InstanceGeometry;

  it("draws only that pattern's copies, where the server put them", () => {
    expect(previewedCopies(solved, "p1", new Map([["m", mesh]]))).toEqual([
      { id: "c1", placement: at(5), geometry: mesh },
    ]);
    expect(previewedCopies(solved, "p1", new Map())).toEqual([]);
  });

  it("reads why a pattern places nothing", () => {
    expect(patternStateOf(solved, "p2")?.error_message).toBe("No.");
    expect(patternStateOf(solved, "gone")).toBeNull();
  });
});

it("hides the stored copies an edit's preview stands in for", () => {
  const scene = [
    { id: "bolt" },
    { id: "c1", patternId: "p1" },
    { id: "c2", patternId: "p2" },
  ] as SceneInstance[];
  expect(withoutPattern(scene, null)).toBe(scene);
  expect(withoutPattern(scene, "p1").map((s) => s.id)).toEqual(["bolt", "c2"]);
});
