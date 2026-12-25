/**
 * What an assembly's menus and tree do to one component or joint at a click:
 * ground it, or take it out. One write each, never over what another window did
 * to the same thing.
 */
import { useCallback, useState } from "react";

import {
  type AssemblyGraphResponse,
  deleteInstance,
  deleteMate,
  type InstanceResponse,
  type MateResponse,
  updateInstance,
} from "../api/assemblies";
import {
  type GraphEdit,
  groundedEdit,
  instanceRemoval,
  mateRemoval,
  saveGraphEdit,
} from "./saveGraphEdit";

export function useGraphVerbs({
  assemblyId,
  graph,
  refreshGraph,
  onError,
}: {
  assemblyId: string;
  graph: AssemblyGraphResponse | undefined;
  refreshGraph: () => Promise<unknown>;
  onError: (message: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (
      edit: GraphEdit,
      send: (version: number) => Promise<{ doc_version: number }>,
      failure: string,
    ) => {
      if (graph === undefined) return;
      setBusy(true);
      onError(null);
      try {
        await saveGraphEdit(assemblyId, edit, graph, send);
      } catch (error) {
        onError(error instanceof Error ? error.message : failure);
      }
      try {
        // After a refusal too: show what it was refused over.
        await refreshGraph();
      } finally {
        setBusy(false);
      }
    },
    [assemblyId, graph, refreshGraph, onError],
  );

  const toggleGrounded = useCallback(
    ({ id, grounded }: InstanceResponse) =>
      run(
        groundedEdit(id, !grounded),
        (expected_version) =>
          updateInstance(assemblyId, id, {
            expected_version,
            grounded: !grounded,
          }),
        "The instance could not be updated.",
      ),
    [assemblyId, run],
  );
  const removeInstance = useCallback(
    ({ id }: InstanceResponse) =>
      run(
        instanceRemoval(id),
        (version) => deleteInstance(assemblyId, id, version),
        "The instance could not be removed.",
      ),
    [assemblyId, run],
  );
  const removeMate = useCallback(
    ({ id }: MateResponse) =>
      run(
        mateRemoval(id),
        (version) => deleteMate(assemblyId, id, version),
        "The mate could not be removed.",
      ),
    [assemblyId, run],
  );
  return { busy, toggleGrounded, removeInstance, removeMate };
}
