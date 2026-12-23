/**
 * Fetch the fillet/chamfer edge preview the open editor asked for
 * (`useEdgePreviewStore.request`) and publish the answer back to the store.
 * Keyed on the tree version, the feature under edit and the selector, so an
 * unchanged selector is one cached answer.
 */
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { fetchEdgePreview } from "../../api/edgePreview";
import {
  busyBackoffMs,
  GeometryBusyError,
  PREVIEW_NO_ANSWER_TRIES,
} from "../../api/geometryBusy";
import { useEdgePreviewStore } from "../../features/edgePreviewStore";

export function useEdgePreview(
  partId: string,
  treeVersion: number | undefined,
  editingFeatureId: string | null,
): void {
  const request = useEdgePreviewStore((s) => s.request);
  const setResult = useEdgePreviewStore((s) => s.setResult);
  const setError = useEdgePreviewStore((s) => s.setError);
  const query = useQuery({
    queryKey: [
      "edge-preview",
      partId,
      treeVersion,
      editingFeatureId,
      JSON.stringify(request),
    ],
    queryFn: () =>
      request === null
        ? Promise.reject(new Error("no preview requested"))
        : fetchEdgePreview(
            partId,
            editingFeatureId,
            request.edges,
            request.chamfer,
          ),
    enabled: request !== null && treeVersion !== undefined,
    staleTime: Infinity,
    // Busy is not an answer about the edges: ask again, quietly.
    retry: (failed, error) =>
      error instanceof GeometryBusyError &&
      !(error.noAnswer && failed + 1 >= PREVIEW_NO_ANSWER_TRIES),
    retryDelay: (attempt, error) =>
      error instanceof GeometryBusyError ? busyBackoffMs(attempt, error) : 0,
  });
  useEffect(() => {
    if (request !== null && query.data !== undefined) setResult(query.data);
  }, [request, query.data, setResult]);
  useEffect(() => {
    if (request !== null && query.error) {
      setError(
        query.error instanceof Error
          ? query.error.message
          : "The edges could not be previewed.",
      );
    }
  }, [request, query.error, setError]);
}
