/**
 * Fetch the rib the open editor asked for (`useRibPreviewStore.request`) and
 * publish the answer. It asks as the fillet preview does: once the value
 * rests, one ask at a time, a superseded one aborted (geometry then skips it if
 * it is still queued), and a busy server asked again.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { fetchEvaluationRequest } from "../../api/measure";
import type { RibParams } from "../../api/partTypes";
import { fetchRibPreview, type RibPreviewResult } from "../../api/ribPreview";
import { latestOnly } from "../../features/latestOnly";
import { useRibPreviewStore } from "../../features/ribPreviewStore";
import { whenFree } from "../../features/whenFree";

/** How long the values must rest before the server is asked. */
export const RIB_QUIET_MS = 150;
/** Previews are looked at once. */
const PREVIEW_GC_MS = 60_000;

export function useRibPreview(
  partId: string,
  treeVersion: number | undefined,
  editingFeatureId: string | null,
): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (treeVersion === undefined) return;
    const store = useRibPreviewStore;
    const scope = [partId, treeVersion, editingFeatureId] as const;
    const once = { staleTime: Infinity, gcTime: PREVIEW_GC_MS, retry: false };
    const build = async (
      params: RibParams,
      signal: AbortSignal,
    ): Promise<RibPreviewResult> => {
      const tree = await queryClient.fetchQuery({
        ...once,
        queryKey: ["evaluation-request", ...scope],
        queryFn: () =>
          fetchEvaluationRequest(partId, editingFeatureId ?? undefined),
      });
      signal.throwIfAborted();
      return queryClient.fetchQuery({
        ...once,
        queryKey: ["rib-preview", ...scope, JSON.stringify(params)],
        queryFn: () => fetchRibPreview({ tree, params }, signal),
      });
    };
    const job = latestOnly<RibParams, RibPreviewResult>({
      quietMs: RIB_QUIET_MS,
      run: (params, signal) => whenFree(() => build(params, signal), signal),
      onResult: (result, params) => store.getState().setResult(params, result),
      onError: (error, params) =>
        store
          .getState()
          .setFailure(
            params,
            error instanceof Error
              ? error.message
              : "The rib could not be previewed.",
          ),
    });
    let asked: RibParams | null = null;
    const sync = () => {
      const { request } = store.getState();
      if (request === asked) return;
      asked = request;
      if (request === null) job.cancel();
      else job.submit(request);
    };
    // An answer about another tree says nothing about this one.
    store.getState().unsettle();
    const stop = store.subscribe(sync);
    sync();
    return () => {
      stop();
      job.cancel();
    };
  }, [queryClient, partId, treeVersion, editingFeatureId]);

  // What is drawn, and an Enter held for it, are for THIS part only.
  useEffect(() => () => useRibPreviewStore.getState().leave(), [partId]);
}
