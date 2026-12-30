import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef } from "react";

import {
  type AssemblyGraphResponse,
  fetchAssemblyGraph,
  type LengthUnit,
  updateAssemblyUnit,
} from "../api/assemblies";
import { type LastUnit, saveUnit } from "../lib/saveUnit";
import { useLatestSave } from "../lib/useLatestSave";

// Document-unit change (docs/design/units.md §U2): a pure re-label under the
// doc_version OCC. No stored mm value changes, so the assembly never
// re-solves — every dimension echo simply re-formats on the next render.
export function useAssemblyUnit(
  assemblyId: string,
  lengthUnit: LengthUnit,
  docVersion: number,
  refreshGraph: () => Promise<unknown>,
) {
  const queryClient = useQueryClient();
  const last = useRef<LastUnit["current"]>(null);
  const save = useCallback(
    async (next: LengthUnit) => {
      // From the cache: the next of two quick choices is saved before the
      // graph the first one refetched has been rendered.
      const graph = queryClient.getQueryData<AssemblyGraphResponse>([
        "assembly",
        assemblyId,
      ]);
      try {
        await saveUnit({
          doc: assemblyId,
          last,
          shown: {
            version: graph?.doc_version ?? docVersion,
            unit: graph?.assembly.length_unit ?? lengthUnit,
          },
          next,
          fetch: async () => {
            const now = await fetchAssemblyGraph(assemblyId);
            return {
              version: now.doc_version,
              unit: now.assembly.length_unit ?? "mm",
            };
          },
          send: (unit, version) =>
            updateAssemblyUnit(assemblyId, unit, version),
        });
      } finally {
        // Refused, the user is asked to look at the unit as it is now.
        await refreshGraph();
      }
    },
    [queryClient, assemblyId, lengthUnit, docVersion, refreshGraph],
  );
  return useLatestSave({
    id: assemblyId,
    stored: lengthUnit,
    save,
    what: "The unit",
  });
}
