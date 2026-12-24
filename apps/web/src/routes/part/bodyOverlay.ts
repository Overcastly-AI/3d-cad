/**
 * The pick overlay of one body of the part: the whole part, or the part as it
 * was before a feature (`features/editPreview`). One key per body, so every
 * pick that reads the same body shares one request.
 *
 * A pick's face ordinals index the DRAWN mesh. Ask for the body that is drawn.
 */
import { fetchPartOverlay } from "../../api/measure";

export function bodyOverlayQuery(
  partId: string,
  treeVersion: number | undefined,
  meshGlbId: string | null,
  beforeFeatureId: string | null,
) {
  return {
    queryKey:
      beforeFeatureId === null
        ? ["overlay", partId, treeVersion, meshGlbId]
        : ["overlay-before", partId, treeVersion, beforeFeatureId],
    queryFn: () => fetchPartOverlay(partId, beforeFeatureId ?? undefined),
    staleTime: Infinity,
    retry: false,
  };
}
