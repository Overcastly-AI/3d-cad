/** Says to Render whether the assembly on screen is the one the user asked for. */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import type { EvaluateAssemblyResult } from "../api/assemblies";
import { usePublishModelState } from "../viewport/render/modelState";

export function usePublishAssemblyModel({
  assemblyId,
  solving,
  failed,
  evaluation,
  drawn,
}: {
  assemblyId: string;
  /** From the click that changes it until its poses are drawn. */
  solving: boolean;
  failed: boolean;
  evaluation: EvaluateAssemblyResult | undefined;
  /** The parts' meshes that are on screen. */
  drawn: ReadonlyMap<string, unknown>;
}): void {
  const queries = useQueryClient();
  const missing = (evaluation?.instances ?? []).some(
    ({ part_mesh_glb_id: mesh }) => mesh != null && !drawn.has(mesh),
  );
  const retry = useCallback(
    () =>
      Promise.all(
        [
          ["assembly", assemblyId],
          ["assembly-eval", assemblyId],
          ["assembly-meshes"],
        ].map((queryKey) => queries.invalidateQueries({ queryKey })),
      ),
    [queries, assemblyId],
  );
  usePublishModelState(
    { rebuilding: solving || (!failed && missing), failed },
    retry,
  );
}
