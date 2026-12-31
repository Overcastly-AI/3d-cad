/**
 * New component: one press makes an empty part that belongs to this assembly,
 * at its origin, and opens it in place to be drawn (Fusion's New Component).
 */
import { useCallback, useRef, useState } from "react";

import {
  type AssemblyGraphResponse,
  createComponent,
  type InstanceResponse,
} from "../api/assemblies";
import type { LastAdd } from "../lib/saveEdit";
import { useLastCommandStore } from "../shortcuts/lastCommand";
import { useEditInPlace } from "./InContextIssues";
import { addToGraph, ownComponentRows } from "./saveGraphEdit";

export function useNewComponent({
  assemblyId,
  graph,
  refreshGraph,
  onError,
}: {
  assemblyId: string;
  graph: AssemblyGraphResponse | undefined;
  refreshGraph: () => Promise<unknown>;
  onError: (message: string | null) => void;
}): { making: boolean; make: () => void } {
  const editInPlace = useEditInPlace(assemblyId);
  const note = useLastCommandStore((state) => state.note);
  const [making, setMaking] = useState(false);
  const running = useRef(false);
  // Sent and perhaps not answered: a second press must not make it twice.
  const last: LastAdd = useRef(null);

  const make = useCallback(() => {
    if (graph === undefined || running.current) return;
    running.current = true;
    setMaking(true);
    note("assembly", "new-component");
    onError(null);
    const there = graph.instances.map((instance) => instance.id);
    void (async () => {
      try {
        const made = await addToGraph<
          InstanceResponse,
          Pick<InstanceResponse, "id" | "ref_document_id">
        >(
          assemblyId,
          last,
          {
            rows: ownComponentRows,
            body: { there },
            is: (row) => !there.includes(row.id),
          },
          graph,
          async (version) =>
            (await createComponent(assemblyId, version)).instance,
          (row) => row,
        );
        // Read first, so the way back shows it.
        await refreshGraph();
        editInPlace(made.ref_document_id, made.id);
      } catch (error) {
        void refreshGraph();
        onError(
          error instanceof Error
            ? error.message
            : "The component could not be made.",
        );
      } finally {
        running.current = false;
        setMaking(false);
      }
    })();
  }, [assemblyId, graph, refreshGraph, onError, editInPlace, note]);

  return { making, make };
}
