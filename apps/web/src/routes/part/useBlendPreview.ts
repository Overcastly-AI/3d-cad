/**
 * Keep the shaded blend preview (`features/blendPreviewStore`) in step with
 * the open Fillet or Chamfer: the edges the dialog would submit
 * (`edgePreviewStore.request`) at the size it carries, built by the server on
 * the body its picks come from.
 *
 * It reads both stores by subscription, never by rendering, so a gauge drag
 * costs this hook one comparison per move; the request waits for the value to
 * rest (`latestOnly`) and for the gauge to be let go: building and swapping a
 * body per move is what a drag on a slow machine feels, and the gauge draws its
 * own live outline meanwhile. The body comes back by content address, under the same
 * query key the part's own mesh uses, so saving the previewed value finds its
 * mesh already here.
 */
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import {
  type BlendPreviewResult,
  fetchBlendPreview,
} from "../../api/blendPreview";
import {
  busyBackoffMs,
  GeometryBusyError,
  PREVIEW_NO_ANSWER_TRIES,
} from "../../api/geometryBusy";
import { fetchEvaluationRequest } from "../../api/measure";
import { fetchBodyMesh, MeshNotFoundError } from "../../api/mesh";
import { useBlendPreviewStore } from "../../features/blendPreviewStore";
import {
  type EdgePreviewRequest,
  useEdgePreviewStore,
} from "../../features/edgePreviewStore";
import { latestOnly } from "../../features/latestOnly";
import { watchPointerHeld } from "../../features/pointerHeld";

/** How long the value must rest before the server is asked. */
export const PREVIEW_QUIET_MS = 200;
/** Previews are looked at once: let their meshes go soon after. */
const PREVIEW_GC_MS = 60_000;
/** Longest a saved preview stands in for a rebuild that never reports. */
const LANDING_MAX_MS = 20_000;
/** ... and for the rebuilt mesh to be parsed, once the rebuild has reported. */
const REBUILT_MAX_MS = 2_000;

interface Draft extends EdgePreviewRequest {
  sizeMm: number;
}

interface Built {
  answer: BlendPreviewResult;
  glb: ArrayBuffer | null;
}

/** Resolve after `ms`; reject at once when `signal` aborts. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(new DOMException("Superseded.", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
}

/**
 * `ask`, again and again while the server is too busy to answer: that says
 * nothing about the fillet, so the dialog says "busy" and the last good
 * preview stays. Ends with the draft it is for (`signal`), or when the server
 * keeps running out of time on it.
 */
async function whenFree<T>(
  ask: () => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  let noAnswers = 0;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await ask();
    } catch (error) {
      if (!(error instanceof GeometryBusyError) || signal.aborted) throw error;
      if (error.noAnswer && (noAnswers += 1) >= PREVIEW_NO_ANSWER_TRIES) {
        throw error;
      }
      useBlendPreviewStore.getState().setBusy();
      await pause(busyBackoffMs(attempt, error), signal);
    }
  }
}

async function build(
  queryClient: QueryClient,
  scope: readonly [string, number, string | null],
  draft: Draft,
  signal: AbortSignal,
): Promise<Built> {
  const [partId, , beforeFeatureId] = scope;
  const once = { staleTime: Infinity, gcTime: PREVIEW_GC_MS, retry: false };
  const tree = await queryClient.fetchQuery({
    ...once,
    queryKey: ["evaluation-request", ...scope],
    queryFn: () => fetchEvaluationRequest(partId, beforeFeatureId ?? undefined),
  });
  const answerKey = ["blend-preview", ...scope, JSON.stringify(draft)];
  const attempt = async (): Promise<Built> => {
    signal.throwIfAborted();
    const answer = await queryClient.fetchQuery({
      ...once,
      queryKey: answerKey,
      queryFn: () =>
        fetchBlendPreview(
          {
            tree,
            edges: draft.edges,
            chamfer: draft.chamfer,
            size_mm: draft.sizeMm,
          },
          signal,
        ),
    });
    // The tree and the mesh are shared with the part's own queries, so those
    // two are never aborted, only not started.
    signal.throwIfAborted();
    const id = answer.mesh_glb_id ?? null;
    if (id === null) return { answer, glb: null };
    const glb = await queryClient.fetchQuery({
      ...once,
      queryKey: ["mesh", partId, id],
      queryFn: () => fetchBodyMesh(id),
    });
    return { answer, glb };
  };
  try {
    return await attempt();
  } catch (error) {
    // The mesh was evicted under a remembered answer: build it again, once.
    if (!(error instanceof MeshNotFoundError)) throw error;
    queryClient.removeQueries({ queryKey: answerKey });
    return attempt();
  }
}

export function useBlendPreview(
  partId: string,
  treeVersion: number | undefined,
  editingFeatureId: string | null,
  /** The tree version the body on screen was evaluated at. */
  evaluatedVersion: number | undefined,
): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (treeVersion === undefined) return;
    const preview = useBlendPreviewStore;
    const job = latestOnly<Draft, Built>({
      quietMs: PREVIEW_QUIET_MS,
      run: (draft, signal) =>
        whenFree(
          () =>
            build(
              queryClient,
              [partId, treeVersion, editingFeatureId],
              draft,
              signal,
            ),
          signal,
        ),
      onResult: ({ answer, glb }, draft) => {
        if (glb !== null) {
          const faces = new Map(
            (answer.faces ?? []).map((face) => [face.index, face.corner]),
          );
          preview.getState().show({ partId, glb, faces });
        } else {
          preview.getState().fail({
            message: answer.error ?? "The result could not be previewed.",
            edges: answer.failed_edges ?? [],
            sizeMm: draft.sizeMm,
            sizeFit: answer.size_fit,
            together: answer.fail_together,
          });
        }
      },
      onError: (error) =>
        preview.getState().fail({
          message:
            error instanceof Error
              ? error.message
              : "The result could not be previewed.",
          edges: [],
        }),
    });
    /** What a held gauge has asked for, to be built when it is let go. */
    let dragged: Draft | null = null;
    const pointer = watchPointerHeld(() => {
      if (dragged === null) return;
      job.submit(dragged);
      dragged = null;
    });
    let asked: { request: EdgePreviewRequest; sizeMm: number } | null = null;
    const sync = () => {
      const { enabled, sizeMm } = preview.getState();
      const { request } = useEdgePreviewStore.getState();
      if (!enabled || sizeMm === null || request === null) {
        if (asked === null) return;
        asked = null;
        dragged = null;
        job.cancel();
        preview.getState().clear();
        return;
      }
      if (asked?.request === request && asked.sizeMm === sizeMm) return;
      asked = { request, sizeMm };
      preview.getState().setUpdating();
      const draft = { ...request, sizeMm };
      if (pointer.held()) {
        job.cancel(); // an answer for before the drag must not land in it
        dragged = draft;
      } else {
        dragged = null;
        job.submit(draft);
      }
    };
    const unsubscribe = [
      preview.subscribe(sync),
      useEdgePreviewStore.subscribe(sync),
    ];
    sync();
    return () => {
      for (const stop of unsubscribe) stop();
      pointer.stop();
      job.cancel();
      preview.getState().clear();
    };
  }, [queryClient, partId, treeVersion, editingFeatureId]);

  // A SAVED preview stands in until the part has rebuilt and its own mesh is
  // drawn (`PreviewableBody` ends it); the timers only bound a rebuild that
  // fails or never answers.
  const landing = useBlendPreviewStore((s) => s.landing);
  useEffect(() => {
    if (landing === null) return;
    const timer = setTimeout(
      () => useBlendPreviewStore.getState().landed(),
      landing === "saved" ? LANDING_MAX_MS : REBUILT_MAX_MS,
    );
    return () => clearTimeout(timer);
  }, [landing]);
  // ... and it stands in for THIS part only: leaving it ends the hold, whose
  // timers go with this hook. A new tree version does not; that is the wait.
  useEffect(() => () => useBlendPreviewStore.getState().landed(), [partId]);
  // Undefined while the new version evaluates: that is the wait, not its end.
  useEffect(() => {
    if (evaluatedVersion !== undefined && evaluatedVersion === treeVersion) {
      useBlendPreviewStore.getState().rebuilt();
    }
  }, [evaluatedVersion, treeVersion]);
}
