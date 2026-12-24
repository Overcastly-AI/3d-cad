/** The meshes of the solve on screen, each fetched once. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";

import type { EvaluateAssemblyResult } from "../api/assemblies";
import { fetchBodyMesh, MeshNotFoundError } from "../api/mesh";

export function useAssemblyMeshes(
  assemblyId: string,
  evaluation: EvaluateAssemblyResult | undefined,
) {
  const queryClient = useQueryClient();
  // Fetch each UNIQUE solved mesh once (dedup by content address); shared
  // instances reuse the one fetch. Keyed on the sorted id set so it only
  // refetches when the mesh set actually changes.
  const meshIds = useMemo(() => {
    const set = new Set<string>();
    for (const inst of evaluation?.instances ?? []) {
      if (inst.part_mesh_glb_id) set.add(inst.part_mesh_glb_id);
    }
    return [...set].sort();
  }, [evaluation]);
  const meshKey = meshIds.join("|");

  const meshesQuery = useQuery({
    queryKey: ["assembly-meshes", meshKey],
    enabled: meshIds.length > 0,
    queryFn: async () => {
      const entries = await Promise.all(
        meshIds.map(async (id) => [id, await fetchBodyMesh(id)] as const),
      );
      return new Map<string, ArrayBuffer>(entries);
    },
    staleTime: Infinity,
    retry: (count, error) => !(error instanceof MeshNotFoundError) && count < 2,
  });

  // A mesh evicted from the store (§7.8) → regenerate by re-evaluating, then
  // refetch. Guarded per mesh-set so an unservable mesh surfaces, never loops.
  const regeneratedFor = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!(meshesQuery.error instanceof MeshNotFoundError)) return;
    if (regeneratedFor.current.has(meshKey)) return;
    regeneratedFor.current.add(meshKey);
    void queryClient.invalidateQueries({
      queryKey: ["assembly-eval", assemblyId],
    });
    void queryClient.invalidateQueries({ queryKey: ["assembly-meshes"] });
  }, [meshesQuery.error, meshKey, assemblyId, queryClient]);

  return useMemo(
    () => meshesQuery.data ?? new Map<string, ArrayBuffer>(),
    [meshesQuery.data],
  );
}
