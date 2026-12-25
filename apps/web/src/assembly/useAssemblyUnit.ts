import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import {
  type AssemblyGraphResponse,
  type LengthUnit,
  updateAssemblyUnit,
} from "../api/assemblies";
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
  const save = useCallback(
    async (next: LengthUnit) => {
      // From the cache: the next of two quick choices is saved before the
      // graph the first one refetched has been rendered.
      const graph = queryClient.getQueryData<AssemblyGraphResponse>([
        "assembly",
        assemblyId,
      ]);
      await updateAssemblyUnit(
        assemblyId,
        next,
        graph?.doc_version ?? docVersion,
      );
      await refreshGraph();
    },
    [queryClient, assemblyId, docVersion, refreshGraph],
  );
  return useLatestSave({
    id: assemblyId,
    stored: lengthUnit,
    save,
    what: "The unit",
  });
}
