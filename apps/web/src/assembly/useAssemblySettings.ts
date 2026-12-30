import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import {
  type AssemblyGraphResponse,
  fetchAssemblyGraph,
  updateAssemblySettings,
} from "../api/assemblies";
import {
  DEFAULT_DOCUMENT_SETTINGS,
  type DocumentSettings,
  type SettingsAt,
  useDocumentSettings,
} from "../lib/useDocumentSettings";

const settingsAt = (graph: AssemblyGraphResponse): SettingsAt => ({
  version: graph.doc_version,
  settings: graph.assembly,
});

export function useAssemblySettings(
  assemblyId: string,
  graph: AssemblyGraphResponse | undefined,
  refreshGraph: () => Promise<unknown>,
) {
  const queryClient = useQueryClient();
  const cached = useCallback(() => {
    const now = queryClient.getQueryData<AssemblyGraphResponse>([
      "assembly",
      assemblyId,
    ]);
    return now === undefined
      ? { version: 0, settings: DEFAULT_DOCUMENT_SETTINGS }
      : settingsAt(now);
  }, [queryClient, assemblyId]);
  const fetch = useCallback(
    async () => settingsAt(await fetchAssemblyGraph(assemblyId)),
    [assemblyId],
  );
  const send = useCallback(
    (change: Partial<DocumentSettings>, version: number) =>
      updateAssemblySettings(assemblyId, change, version),
    [assemblyId],
  );
  return useDocumentSettings(graph?.assembly ?? DEFAULT_DOCUMENT_SETTINGS, {
    id: assemblyId,
    cached,
    fetch,
    send,
    refresh: refreshGraph,
  });
}
