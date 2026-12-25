/**
 * Which component a ray means. The nearest body wins. Where two meet, as mated
 * faces do, the ray hits both at the same distance, and the selected one wins.
 */
export interface ComponentHit {
  componentId: string;
  distance: number;
}

/** Two bodies this close along the ray (mm) are at the same place. */
const TIE_MM = 1e-3;

export function componentUnder(
  hits: readonly ComponentHit[],
  selectedId: string | null,
): string | null {
  let nearest: ComponentHit | null = null;
  for (const hit of hits) {
    if (nearest === null || hit.distance < nearest.distance) nearest = hit;
  }
  if (nearest === null) return null;
  const limit = nearest.distance + TIE_MM;
  return hits.some(
    (hit) => hit.componentId === selectedId && hit.distance <= limit,
  )
    ? selectedId
    : nearest.componentId;
}
