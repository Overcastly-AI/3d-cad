/**
 * What an assembly's menus and tree do to one component or joint at a click:
 * ground it, rename it or take it out, or all the copies of one part. One write each, never over what another window did
 * to the same thing.
 */
import { useCallback, useState } from "react";

import {
  type AssemblyGraphResponse,
  batchInstances,
  deleteInstance,
  deleteMate,
  type InstanceResponse,
  type MateResponse,
  updateInstance,
} from "../api/assemblies";
import {
  componentRename,
  type GraphEdit,
  groundedEdit,
  instanceRemoval,
  mateRemoval,
  releasedEdit,
  saveGraphEdit,
  severalGrounded,
  severalRemoval,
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
  /** Resolves to whether it was done: false once the user has been told why
   * not. */
  const run = useCallback(
    async (
      edit: GraphEdit,
      send: (version: number) => Promise<{ doc_version: number }>,
      failure: string,
    ) => {
      if (graph === undefined) return false;
      setBusy(true);
      onError(null);
      let done = true;
      try {
        await saveGraphEdit(assemblyId, edit, graph, send);
      } catch (error) {
        done = false;
        onError(error instanceof Error ? error.message : failure);
      }
      try {
        // After a refusal too: show what it was refused over.
        await refreshGraph();
      } finally {
        setBusy(false);
      }
      return done;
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
        "The component could not be changed.",
      ),
    [assemblyId, run],
  );
  /** Let a component held on a face go, *where* it stands now. */
  const release = useCallback(
    ({ id }: InstanceResponse, where?: InstanceResponse["placement"]) =>
      run(
        releasedEdit(id),
        (expected_version) =>
          updateInstance(assemblyId, id, {
            expected_version,
            release: true,
            ...(where === undefined ? {} : { placement: where }),
          }),
        "The component could not be released.",
      ),
    [assemblyId, run],
  );
  const removeInstance = useCallback(
    ({ id }: InstanceResponse) =>
      run(
        instanceRemoval(id),
        (version) => deleteInstance(assemblyId, id, version),
        "The component could not be removed.",
      ),
    [assemblyId, run],
  );
  const removeMate = useCallback(
    ({ id }: MateResponse) =>
      run(
        mateRemoval(id),
        (version) => deleteMate(assemblyId, id, version),
        "The joint could not be removed.",
      ),
    [assemblyId, run],
  );
  /** *was*: the whole name it had when the field opened. */
  const renameInstance = useCallback(
    (id: string, was: string, name: string) =>
      run(
        componentRename(id, was, name),
        (expected_version) =>
          updateInstance(assemblyId, id, { expected_version, name }),
        "The component could not be renamed.",
      ),
    [assemblyId, run],
  );
  const batch = useCallback(
    (ids: readonly string[], action: "ground" | "unground" | "remove") =>
      run(
        action === "remove"
          ? severalRemoval(ids)
          : severalGrounded(ids, action === "ground"),
        (expected_version) =>
          batchInstances(assemblyId, {
            expected_version,
            instance_ids: [...ids],
            action,
          }),
        "The components could not be changed.",
      ),
    [assemblyId, run],
  );
  return {
    busy,
    toggleGrounded,
    release,
    removeInstance,
    removeMate,
    renameInstance,
    batch,
  };
}
