/**
 * The viewport's scene instances: the graph's components at their poses, with
 * each rigid sub-assembly drawn as the parts inside it (ASM-A3).
 *
 * A part instanced directly is one scene instance, as before. A sub-assembly
 * instance becomes one scene instance per part it places, keyed by that part's
 * occurrence id and tagged with the sub-assembly (`groupId`): they share its
 * grounding and visibility, and a Move or joint drive of the
 * sub-assembly carries them all with it.
 */
import type {
  EvaluateAssemblyResult,
  InstancePlacementResult,
  InstanceResponse,
  Placement,
} from "../api/assemblies";
import type { InstanceGeometry } from "../viewport/useInstanceGeometries";
import type { SceneInstance } from "../viewport/AssemblyScene";
import {
  insideMode,
  visibilityModeOf,
  type VisibilityState,
} from "../viewport/instanceVisibility";
import { copyNames } from "./copyNames";
import { placementToScene } from "./placement";
import { nestedPlacement, type NestedPart } from "./subAssemblies";
import { occurrenceLooks, type PartLooks } from "./usePartLooks";
import { occurrenceTints, type PartColours } from "./usePartColours";

export interface SceneInputs {
  instances: readonly InstanceResponse[];
  evaluation: EvaluateAssemblyResult | undefined;
  nested: ReadonlyMap<string, NestedPart>;
  subPoses: ReadonlyMap<string, Placement>;
  /** A component's pose held by Move or a joint drive, else null. */
  componentOverride: (instanceId: string) => Placement | null;
  /** The joint dialog's server-solved preview of any placed part, else null. */
  preview: (id: string) => Placement | null;
  byMeshId: ReadonlyMap<string, InstanceGeometry>;
  visibility: VisibilityState;
  /** Each part's colours (APPEARANCE); a part not in it is the default grey. */
  colours?: ReadonlyMap<string, PartColours>;
  /** What each part is drawn as in the realistic display style. */
  looks?: ReadonlyMap<string, PartLooks>;
}

export function buildSceneInstances(input: SceneInputs): SceneInstance[] {
  const rows = new Map<string, InstancePlacementResult>(
    (input.evaluation?.instances ?? []).map((row) => [row.instance_id, row]),
  );
  const partsOf = new Map<string, NestedPart[]>();
  for (const part of input.nested.values()) {
    const list = partsOf.get(part.groupId) ?? [];
    list.push(part);
    partsOf.set(part.groupId, list);
  }
  const geometryOf = (row: InstancePlacementResult | undefined) => {
    const id = row?.part_mesh_glb_id ?? null;
    return id ? (input.byMeshId.get(id) ?? null) : null;
  };

  const coloursOf = (
    partDocumentId: string,
    row: InstancePlacementResult | undefined,
  ): Pick<SceneInstance, "tint" | "faceTints" | "looks"> => {
    const colours = input.colours?.get(partDocumentId);
    return {
      tint: colours?.tint ?? null,
      faceTints: occurrenceTints(
        colours,
        row?.part_mesh_glb_id ?? null,
        row?.mirror?.opposite_hand === true,
      ),
      ...(input.looks === undefined
        ? {}
        : {
            looks: occurrenceLooks(
              input.looks.get(partDocumentId),
              row?.part_mesh_glb_id ?? null,
              row?.mirror?.opposite_hand === true,
            ),
          }),
    };
  };

  const out: SceneInstance[] = [];
  input.instances.forEach((instance) => {
    const visibility = visibilityModeOf(input.visibility, instance.id);
    const held = input.componentOverride(instance.id);
    if (instance.ref_document_kind === "assembly") {
      const solvedGroup = input.subPoses.get(instance.id) ?? instance.placement;
      for (const part of partsOf.get(instance.id) ?? []) {
        const row = rows.get(part.id);
        const solved = row?.placement ?? solvedGroup;
        const placement =
          (held !== null
            ? nestedPlacement(held, solvedGroup, solved)
            : input.preview(part.id)) ?? solved;
        out.push({
          id: part.id,
          name: `${instance.name} / ${part.name}`,
          componentName: instance.name,
          grounded: instance.grounded,
          transform: placementToScene(placement),
          geometry: geometryOf(row),
          visibility: insideMode(input.visibility, instance.id, part.id),
          groupId: instance.id,
          patternCopy: part.copy === true,
          ...coloursOf(part.partDocumentId, row),
        });
      }
      return;
    }
    const row = rows.get(instance.id);
    const placement =
      held ??
      input.preview(instance.id) ??
      row?.placement ??
      instance.placement;
    out.push({
      id: instance.id,
      name: instance.name,
      grounded: instance.grounded,
      transform: placementToScene(placement),
      geometry: geometryOf(row),
      visibility,
      ...coloursOf(instance.ref_document_id, row),
    });
  });
  // Component pattern copies (ASM-A3) and mirror twins (ASM-MIRROR-COMPONENT):
  // placed by geometry after the solve and drawn with their own mesh (an
  // opposite hand's is the reflected part's). A click on one selects the
  // seed, as in Fusion, where copies follow the component they repeat.
  const byPath = new Map(
    [...rows.values()].map((row) => [(row.path ?? []).join("/"), row]),
  );
  /** The part a copied sub-assembly's row repeats: the seed's, inside it. */
  const seedPartOf = (seedId: string, path: readonly string[]): string =>
    byPath.get([seedId, ...path.slice(1)].join("/"))?.instance_id ?? "";
  const names = copyNames(
    input.instances,
    input.evaluation?.instances ?? [],
    input.nested,
  );
  for (const row of input.evaluation?.instances ?? []) {
    const seedId =
      row.pattern?.seed_instance_id ?? row.mirror?.seed_instance_id;
    if (seedId === undefined) continue;
    const seed = input.instances.find((i) => i.id === seedId);
    if (seed === undefined) continue;
    const inside =
      seed.ref_document_kind === "part"
        ? null
        : seedPartOf(seed.id, row.path ?? []);
    out.push({
      id: row.instance_id,
      name: names.get(row.instance_id) ?? seed.name,
      grounded: false,
      transform: placementToScene(row.placement),
      geometry: geometryOf(row),
      visibility:
        inside === null
          ? visibilityModeOf(input.visibility, seed.id)
          : insideMode(input.visibility, seed.id, inside),
      groupId: seed.id,
      ...(row.pattern ? { patternId: row.pattern.pattern_id } : {}),
      patternCopy: true,
      ...coloursOf(
        inside === null
          ? seed.ref_document_id
          : (input.nested.get(inside)?.partDocumentId ?? ""),
        row,
      ),
    });
  }
  return out;
}

/** The scene without `patternId`'s stored copies: a live preview of that
 * pattern stands in for them. */
export function withoutPattern(
  scene: readonly SceneInstance[],
  patternId: string | null,
): readonly SceneInstance[] {
  return patternId === null
    ? scene
    : scene.filter((instance) => instance.patternId !== patternId);
}

/** A component's current pose: held by Move / a drive, else solved, else seed. */
export function componentPose(
  instance: InstanceResponse,
  evaluation: EvaluateAssemblyResult | undefined,
  subPoses: ReadonlyMap<string, Placement>,
): Placement {
  if (instance.ref_document_kind === "assembly") {
    return subPoses.get(instance.id) ?? instance.placement;
  }
  return (
    evaluation?.instances.find((row) => row.instance_id === instance.id)
      ?.placement ?? instance.placement
  );
}
