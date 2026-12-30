/**
 * The workspace's sub-assembly data (ASM-A3): each referenced sub-assembly's
 * evaluation request (embedded in the parent's evaluate / export / clash
 * requests), and the nested parts the solve placed (pick overlays live in
 * `pickOverlays.ts`).
 *
 * The requests are fetched on every mount and focus (no stale window): a part
 * edited inside a sub-assembly does not move the parent's `doc_version`, so
 * re-reading them is how the parent picks the edit up. `stamp` changes with
 * their content and keys the evaluation.
 */
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import {
  fetchAssemblyEvaluationRequest,
  type AssemblyGraphResponse,
  type SubAssemblyRequest,
} from "../api/assemblies";
import type {
  EvaluateAssemblyRequest,
  EvaluateAssemblyResult,
  Placement,
} from "../api/assemblies";
import { innerParts, type InnerParts } from "./innerParts";
import {
  nestedParts,
  subAssemblyPoses,
  subAssemblyStamp,
  uniqueSubAssemblyIds,
  type NestedPart,
} from "./subAssemblies";
import { usePreferencesStore } from "../settings/preferences";
import { useLastSettled } from "./useLastSettled";
import { useMaterialName } from "./useMaterialName";

const NO_REQUESTS: ReadonlyMap<string, SubAssemblyRequest> = new Map();

export interface SubAssemblies {
  requests: ReadonlyMap<string, SubAssemblyRequest>;
  stamp: string;
  /** Every referenced sub-assembly has loaded (true when there are none). */
  ready: boolean;
  fetching: boolean;
  error: Error | null;
}

export function useSubAssemblies(
  assemblyId: string,
  graph: AssemblyGraphResponse | undefined,
): SubAssemblies {
  const ids = useMemo(
    () => (graph ? uniqueSubAssemblyIds(graph) : []),
    [graph],
  );
  const key = ids.join("|");
  const query = useQuery({
    queryKey: ["assembly-sub-requests", assemblyId, graph?.doc_version, key],
    enabled: ids.length > 0,
    queryFn: async () =>
      new Map(
        await Promise.all(
          ids.map(
            async (id) =>
              [id, await fetchAssemblyEvaluationRequest(id)] as const,
          ),
        ),
      ),
    staleTime: 0,
  });
  const requests = ids.length === 0 ? NO_REQUESTS : query.data;
  return {
    requests: requests ?? NO_REQUESTS,
    stamp: requests ? subAssemblyStamp(requests) : "",
    ready: requests !== undefined,
    fetching: query.isFetching,
    error: query.error,
  };
}

/** The solve's nested parts (by occurrence id) and sub-assembly poses. */
export function useNestedSolve(
  evaluation: EvaluateAssemblyResult | undefined,
  request: EvaluateAssemblyRequest | null,
): {
  nested: ReadonlyMap<string, NestedPart>;
  subPoses: ReadonlyMap<string, Placement>;
} {
  const nested = useMemo(
    () => nestedParts(evaluation, request),
    [evaluation, request],
  );
  const subPoses = useMemo(() => subAssemblyPoses(evaluation), [evaluation]);
  return { nested, subPoses };
}

/** What the sub-assemblies hold, for the tree and what is picked in it. It is
 * kept while a part is read again, so the rows that are open stay. */
export function useInnerParts(
  assemblyId: string,
  request: EvaluateAssemblyRequest | null,
  evaluation: EvaluateAssemblyResult | undefined,
  error: Error | null,
): {
  inner: InnerParts;
  /** Why there is nothing to list: "" while it is read, null once it is. */
  missing: string | null;
} {
  const held = useLastSettled(request, assemblyId);
  const materialName = useMaterialName();
  const identical = usePreferencesStore((state) => state.group_components);
  const inner = useMemo(
    () => innerParts(held, evaluation, materialName, identical),
    [held, evaluation, materialName, identical],
  );
  return { inner, missing: held === null ? (error?.message ?? "") : null };
}
