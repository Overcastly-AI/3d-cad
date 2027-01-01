/**
 * An assembly as stored, and as solved: the graph, the parts it refers to, and
 * the one evaluation of them. Each is kept under the version it was read for, so
 * a late answer for an older version never stands in for the newest.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import {
  evaluateCommittedAssembly,
  fetchAssemblyGraph,
} from "../api/assemblies";
import type { FeatureTreeResponse } from "../api/parts";
import { fetchAssemblyPartDocs } from "../features/assemblyPartDocs";
import {
  buildEvaluateAssemblyRequest,
  uniquePartDocumentIds,
} from "./evaluateRequest";
import { useSubAssemblies } from "./useSubAssemblies";

const NO_PART_TREES = new Map<string, FeatureTreeResponse>();

export function useAssemblyBuild(assemblyId: string) {
  const graphQuery = useQuery({
    queryKey: ["assembly", assemblyId],
    queryFn: () => fetchAssemblyGraph(assemblyId),
  });
  const graph = graphQuery.data;
  const docVersion = graph?.doc_version ?? 0;
  const instances = useMemo(() => graph?.instances ?? [], [graph]);

  const partDocIds = useMemo(
    () => (graph ? uniquePartDocumentIds(graph) : []),
    [graph],
  );
  const partDocKey = partDocIds.join("|");

  // Each unique referenced part, fetched once (instances sharing a part share
  // it): its feature TREE — the intent geometry evaluates — and its MATERIAL
  // assignment, which is what lets the roll-up report a mass at all. The part
  // ROW also carries `tree_version`, which stamps the evaluate key below: a
  // material (or any other) edit to a referenced part does NOT bump the
  // assembly's `doc_version`, so without that stamp the cached evaluation
  // outlived the change it was built from.
  const partDocsQuery = useQuery({
    queryKey: ["assembly-part-docs", assemblyId, docVersion, partDocKey],
    enabled: partDocIds.length > 0,
    queryFn: () => fetchAssemblyPartDocs(partDocIds),
    staleTime: 30_000,
  });
  // An assembly of sub-assemblies only has no part rows to wait for.
  const partTrees =
    partDocIds.length === 0 ? NO_PART_TREES : partDocsQuery.data?.trees;
  const partMaterials = partDocsQuery.data?.materials;
  const partStamp = partDocsQuery.data?.stamp ?? "";
  const subs = useSubAssemblies(assemblyId, graph);

  const solvable =
    graph !== undefined &&
    instances.length > 0 &&
    partTrees !== undefined &&
    subs.ready;

  // Evaluate: one shared mesh per unique part + a solved pose per instance.
  const evalQuery = useQuery({
    queryKey: ["assembly-eval", assemblyId, docVersion, partStamp, subs.stamp],
    enabled: solvable,
    queryFn: () =>
      evaluateCommittedAssembly(
        buildEvaluateAssemblyRequest(
          graph as NonNullable<typeof graph>,
          partTrees as Map<string, FeatureTreeResponse>,
          partMaterials,
          subs.requests,
        ),
      ),
    staleTime: Infinity,
    // Keep the prior evaluation visible while a doc_version bump refetches, so
    // solved geometry never blinks to null mid-refetch. Without this, every
    // mate/grounded/instance mutation empties evaluation → sceneFitKey collapses
    // to "" and back → CameraRig re-fits and teleports the camera away from the
    // view the user orbited to in order to author the mate.
    placeholderData: keepPreviousData,
  });
  return {
    graphQuery,
    graph,
    docVersion,
    instances,
    partDocsQuery,
    partTrees,
    partMaterials,
    partStamp,
    subs,
    evalQuery,
    evaluation: evalQuery.data,
    /** There is something to solve, and all that the solve needs is read. */
    solvable,
  };
}
