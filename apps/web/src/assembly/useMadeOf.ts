/** The materials a part's bodies are really made of. */
import { useQuery } from "@tanstack/react-query";

import { placeAppearances } from "../api/appearances";
import type { MaterialAssignment, MaterialKey } from "../api/materials";
import { fetchEvaluationRequest } from "../api/measure";

/**
 * Each material once. The part's own material counts only while a body without
 * one of its own uses it, and a body's own only while the body exists; which
 * bodies there are is geometry's to say, so a part with such overrides, or
 * an add-on's members, is null until it has answered.
 */
export function useMadeOf(
  partId: string,
  meshGlbId: string | null,
  materials: MaterialAssignment | null | undefined,
  /** It has an add-on's feature (a wall), which gives members materials. */
  addOn = false,
): readonly MaterialKey[] | null {
  const mixed = addOn || (materials?.bodies ?? []).length > 0;
  const placed = useQuery({
    queryKey: ["part-made-of", partId, meshGlbId, JSON.stringify(materials)],
    enabled: mixed && meshGlbId !== null,
    queryFn: async () =>
      placeAppearances(await fetchEvaluationRequest(partId), [], [], {
        bodies: true,
      }),
    staleTime: Infinity,
    retry: false,
  });
  if (meshGlbId === null) return [];
  if (!mixed) {
    return materials?.default_material ? [materials.default_material] : [];
  }
  if (placed.data === undefined) return null;
  return [
    ...new Set(
      (placed.data.bodies ?? []).flatMap((body) =>
        body.material ? [body.material] : [],
      ),
    ),
  ];
}
