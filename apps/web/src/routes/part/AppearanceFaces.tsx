/** The Appearance panel's face pick, over the body in the viewport. */
import { useQuery } from "@tanstack/react-query";

import { fetchPartOverlay } from "../../api/measure";
import { AppearanceFaceOverlay } from "../../viewport/AppearanceFaceOverlay";
import type { Appearances } from "./useAppearances";

export function AppearanceFaces({
  appearances,
  partId,
  treeVersion,
  meshGlbId,
}: {
  appearances: Appearances;
  partId: string;
  treeVersion: number | undefined;
  meshGlbId: string | null;
}) {
  const { picking, faces } = appearances;
  // The overlay request every face pick shares: one cache entry per body.
  const overlay = useQuery({
    queryKey: ["overlay", partId, treeVersion, meshGlbId],
    queryFn: () => fetchPartOverlay(partId),
    enabled: picking && meshGlbId !== null,
    staleTime: Infinity,
    retry: false,
  });
  if (!picking || meshGlbId === null) return null;
  return (
    <AppearanceFaceOverlay
      faces={overlay.data?.faces ?? null}
      picked={faces.picked}
      onToggle={faces.toggle}
    />
  );
}
