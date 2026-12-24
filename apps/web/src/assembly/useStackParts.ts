/**
 * The placed parts as the fastener tools read holes from them: their round
 * rims, the threads their Hole features cut, and which are screws. And what
 * both tools (insert, and change in place) take from the workspace.
 */
import { useMemo } from "react";

import type {
  EvaluateAssemblyRequest,
  InstanceResponse,
  MateResponse,
} from "../api/assemblies";
import type { OverlayResult } from "../api/measure";
import type { FeatureTreeResponse } from "../api/parts";
import type { SceneInstance } from "../viewport/AssemblyScene";
import { calloutsOf, readRims, type StackPart } from "./fasteners";
import { sceneToPlacement } from "./placement";
import type { NestedPart } from "./subAssemblies";

export interface FastenerToolInput {
  assemblyId: string;
  docVersion: number;
  instances: readonly InstanceResponse[];
  mates: readonly MateResponse[];
  /** Every placed part as drawn, sub-assembly parts included. */
  sceneInstances: readonly SceneInstance[];
  overlaysByInstance: ReadonlyMap<string, OverlayResult>;
  partTrees: ReadonlyMap<string, FeatureTreeResponse> | undefined;
  nested: ReadonlyMap<string, NestedPart>;
  evaluateRequest: EvaluateAssemblyRequest | null;
  nameOf: (instanceId: string) => string;
  refreshGraph: () => Promise<unknown>;
}

export function useStackParts(
  open: boolean,
  input: FastenerToolInput,
): StackPart[] {
  const { instances, sceneInstances, overlaysByInstance, partTrees, nested } =
    input;
  return useMemo<StackPart[]>(() => {
    if (!open) return [];
    const documentOf = new Map(instances.map((i) => [i.id, i.ref_document_id]));
    return sceneInstances.flatMap((scene) => {
      const overlay = overlaysByInstance.get(scene.id);
      if (overlay === undefined || scene.visibility === "hidden") return [];
      const inner = nested.get(scene.id);
      const tree = partTrees?.get(documentOf.get(scene.id) ?? "");
      const fastener = inner?.fastener ?? tree?.fastener ?? null;
      return [
        {
          id: scene.id,
          placement: sceneToPlacement(scene.transform),
          rims: readRims(overlay),
          callouts: calloutsOf(
            inner !== undefined
              ? inner.features.map((f) => f.feature)
              : (tree?.features ?? [])
                  .filter((f) => !f.rolled_back)
                  .map((f) => f.feature),
          ),
          isScrew: fastener?.thread?.external === true,
        },
      ];
    });
  }, [open, instances, sceneInstances, overlaysByInstance, partTrees, nested]);
}
