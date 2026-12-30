/**
 * The pick data of the body ON SCREEN, or nothing.
 *
 * Face and edge numbers index one mesh. A cached body can be asked for and
 * answered while the viewport still shows the one before it, because the new
 * mesh has to be parsed first; pairing the two put a hole on the bottom face
 * when the top was clicked. So the answer is stamped with the mesh it
 * describes, `ModelMesh` publishes which mesh it has drawn, and every pick,
 * hover, mark and highlight reads its data through here, where they must be
 * the same mesh.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { fetchPartOverlay, type OverlayResult } from "../../api/measure";
import { usePartViewStore } from "../../viewport/partView";

/** The body the viewport is asked to draw: which mesh, from which tree. */
export interface DrawnBody {
  partId: string;
  meshId: string | null;
  /** The tree version the mesh was built from (`EvaluateTreeResult`). */
  builtFrom: number | undefined;
  /** The feature whose input body this is, or null for the whole part. */
  beforeId: string | null;
}

/** Pick data and the mesh it describes; null when it describes a newer tree. */
export interface StampedOverlay extends OverlayResult {
  meshId: string | null;
}

export async function fetchStampedOverlay(
  body: DrawnBody,
): Promise<StampedOverlay> {
  const { overlay, treeVersion } = await fetchPartOverlay(
    body.partId,
    body.beforeId ?? undefined,
  );
  // The tree can move between the evaluation and this request.
  return {
    ...overlay,
    meshId: treeVersion === body.builtFrom ? body.meshId : null,
  };
}

/** Is the mesh the viewport was asked for the one it has parsed and drawn? */
export function useOnScreen(meshId: string | null): boolean {
  return usePartViewStore(
    (state) => meshId !== null && state.pickMeshId === meshId,
  );
}

export function useDrawnOverlay(
  body: DrawnBody,
  enabled: boolean,
): { overlay: StampedOverlay | null; error: Error | null } {
  const queryClient = useQueryClient();
  const onScreen = useOnScreen(body.meshId);
  const { partId, meshId, builtFrom, beforeId } = body;
  const { data, error } = useQuery({
    // One entry per body, so every pick on it shares one request.
    queryKey: ["overlay", partId, builtFrom, meshId, beforeId],
    queryFn: () => fetchStampedOverlay(body),
    enabled: enabled && meshId !== null,
    staleTime: Infinity,
    // A change that leaves the body as it was leaves its pick data as it was.
    placeholderData: (before) =>
      before !== undefined && before.meshId === meshId ? before : undefined,
    retry: false,
  });
  // Someone else changed the part: read the tree again, and the body with it.
  const outdated = enabled && data !== undefined && data.meshId === null;
  useEffect(() => {
    if (outdated)
      void queryClient.invalidateQueries({ queryKey: ["features", partId] });
  }, [outdated, partId, queryClient]);
  const overlay =
    onScreen && data !== undefined && data.meshId === meshId ? data : null;
  return { overlay, error };
}
