/**
 * Fetch the rib the open editor asked for (`useRibPreviewStore.request`) and
 * publish the answer. Keyed on the tree version, the rib under edit and the
 * params; typing is debounced so a number is asked for once, not per digit.
 */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { fetchRibPreview } from "../../api/ribPreview";
import { useRibPreviewStore } from "../../features/ribPreviewStore";

const SETTLE_MS = 150;

export function useRibPreview(
  partId: string,
  treeVersion: number | undefined,
  editingFeatureId: string | null,
): void {
  const request = useRibPreviewStore((s) => s.request);
  const setResult = useRibPreviewStore((s) => s.setResult);
  const setFailure = useRibPreviewStore((s) => s.setFailure);
  const [asked, setAsked] = useState(request);
  useEffect(() => {
    const timer = window.setTimeout(() => setAsked(request), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [request]);
  const query = useQuery({
    queryKey: [
      "rib-preview",
      partId,
      treeVersion,
      editingFeatureId,
      JSON.stringify(asked),
    ],
    queryFn: () =>
      asked === null
        ? Promise.reject(new Error("no preview requested"))
        : fetchRibPreview(partId, editingFeatureId, asked),
    enabled: asked !== null && treeVersion !== undefined,
    staleTime: Infinity,
    retry: false,
  });
  useEffect(() => {
    if (asked === null) return;
    if (query.data !== undefined) setResult(asked, query.data);
    else if (query.error) {
      setFailure(
        asked,
        query.error instanceof Error
          ? query.error.message
          : "The rib could not be previewed.",
      );
    }
  }, [asked, query.data, query.error, setResult, setFailure]);
}
