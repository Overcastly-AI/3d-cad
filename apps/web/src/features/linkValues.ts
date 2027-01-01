import type { FeatureTreeResponse } from "../api/parts";
import { inContextLinks } from "../sketch/project";

/**
 * The stored values of a part's links into its assemblies, as one string, or
 * null when it has none. An assembly's check stores a moved link's new value
 * without a new tree version, so a part with links is known by its version AND
 * these.
 */
export function linkValues(
  features: Readonly<FeatureTreeResponse["features"]>,
): string | null {
  const values = features.flatMap(({ id, feature }) =>
    feature.type === "sketch"
      ? inContextLinks(feature.params.entities ?? []).map(
          (link) => [id, link.occurrence_id, link.resolved ?? null] as const,
        )
      : [],
  );
  return values.length === 0 ? null : JSON.stringify(values);
}
