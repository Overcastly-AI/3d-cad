/** What colour each part of an assembly is drawn in (APPEARANCE-ASSEMBLY-MIXED). */
import { describe, expect, it } from "vitest";

import type {
  EvaluateAssemblyResult,
  InstanceResponse,
} from "../api/assemblies";
import type { FeatureTreeResponse } from "../api/parts";
import { appearanceTint } from "../features/appearances";
import { buildSceneInstances } from "./sceneInstances";
import type { NestedPart } from "./subAssemblies";
import {
  occurrenceTints,
  type PartColours,
  placedColours,
  plainColours,
} from "./usePartColours";

const tree = (...types: string[]) =>
  ({
    features: types.map((type, n) => ({
      id: `f${n}`,
      name: type,
      feature: { type, params: { operation: "add", merge: type !== "pipe" } },
    })),
  }) as unknown as FeatureTreeResponse;
const body = (id: string, color = "#c0392b") => ({
  base_feature_id: id,
  finish: "custom" as const,
  color,
});
const RED = appearanceTint("#c0392b");

describe("plainColours", () => {
  it("asks nothing of an uncoloured part or a coloured one-body part", () => {
    const none = { appearances: [], faceAppearances: [] };
    expect(plainColours(none, undefined)).toEqual({ tint: null, faces: null });
    expect(
      plainColours(
        { appearances: [body("f1")], faceAppearances: [] },
        tree("sketch", "extrude", "hole"),
      ),
    ).toEqual({ tint: RED, faces: null });
    // A turned grain alone is no color.
    const turned = { ...body("f1"), turned: true, material_look: true };
    expect(
      plainColours(
        { appearances: [turned], faceAppearances: [] },
        tree("sketch", "extrude"),
      ),
    ).toEqual({ tint: null, faces: null });
  });

  it("leaves several bodies, coloured faces and copied bodies to geometry", () => {
    const stored = { appearances: [body("f1")], faceAppearances: [] };
    expect(plainColours(stored, tree("sketch", "extrude", "pipe"))).toBeNull();
    expect(
      plainColours(stored, tree("sketch", "extrude", "mirror")),
    ).toBeNull();
    expect(plainColours(stored, undefined)).toBeNull();
    const face = {
      base_feature_id: "f1",
      topo_name: "f1:end",
      finish: "custom" as const,
      color: "#1f6feb",
    };
    expect(
      plainColours(
        { appearances: [], faceAppearances: [face] },
        tree("sketch", "extrude"),
      ),
    ).toBeNull();
  });
});

it("tints the material where every face agrees, else each face", () => {
  const answer = {
    mesh_glb_id: "m",
    palette: ["#c0392b"],
    entries: [],
    faces: [],
  };
  expect(placedColours({ ...answer, face_colors: [0, 0] })).toEqual({
    tint: RED,
    faces: null,
  });
  expect(placedColours({ ...answer, face_colors: [] }).tint).toBeNull();
  expect(placedColours({ ...answer, face_colors: [null, 0] })).toEqual({
    tint: null,
    faces: { meshGlbId: "m", count: 2, tints: new Map([[1, RED]]) },
  });
});

const MIXED: PartColours = {
  tint: null,
  faces: { meshGlbId: "m", count: 2, tints: new Map([[1, RED]]) },
};

it("draws the faces on the mesh they are numbered in, or its reflection", () => {
  expect(occurrenceTints(MIXED, "m")).toBe(MIXED.faces);
  expect(occurrenceTints(MIXED, "newer")).toBeNull();
  expect(occurrenceTints(MIXED, "reflected", true)).toBe(MIXED.faces);
  expect(occurrenceTints(undefined, "m")).toBeNull();
});

it("colours a part wherever it is placed: alone, nested, and in copies", () => {
  const placement = {
    position: { x: 0, y: 0, z: 0 },
    orientation: { x: 0, y: 0, z: 0, w: 1 },
  };
  const component = (id: string, kind: "part" | "assembly", ref: string) =>
    ({
      id,
      name: id,
      grounded: false,
      placement,
      ref_document_kind: kind,
      ref_document_id: ref,
    }) as unknown as InstanceResponse;
  const row = (instance_id: string, more: object = {}) => ({
    instance_id,
    part_mesh_glb_id: "m",
    placement,
    ...more,
  });
  const scene = buildSceneInstances({
    instances: [
      component("a", "part", "P"),
      component("s", "assembly", "S"),
      component("grey", "part", "Q"),
    ],
    evaluation: {
      instances: [
        row("a"),
        row("n", { path: ["s", "inner"] }),
        row("grey"),
        row("a-twin", {
          part_mesh_glb_id: "reflected",
          mirror: { seed_instance_id: "a", opposite_hand: true },
        }),
        row("s-copy", {
          path: ["copy", "inner"],
          pattern: { pattern_id: "p", seed_instance_id: "s", index: 1 },
        }),
      ],
    } as unknown as EvaluateAssemblyResult,
    nested: new Map([
      [
        "n",
        {
          id: "n",
          groupId: "s",
          name: "Inner",
          partDocumentId: "P",
          features: [],
        } satisfies NestedPart,
      ],
    ]),
    subPoses: new Map(),
    componentOverride: () => null,
    preview: () => null,
    byMeshId: new Map(),
    visibility: {} as never,
    colours: new Map([["P", MIXED]]),
  });
  const tinted = new Map(scene.map((one) => [one.id, one.faceTints ?? null]));
  for (const id of ["a", "n", "a-twin", "s-copy"]) {
    expect(tinted.get(id), id).toBe(MIXED.faces);
  }
  expect(tinted.get("grey")).toBeNull();
});
