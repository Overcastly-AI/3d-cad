/**
 * What a custom feature's browser row says about its plugin (PLUGIN-UI,
 * RESEARCH §23). One whose plugin (or pinned version) this server lacks still
 * rebuilds from its stored members; its row wears a read-only stamp with the
 * version.
 */
import { Stamp } from "@loft/design";

import type { PluginManifest } from "../api/plugins";
import { type CustomRow, pluginAvailability } from "../features/customFeature";

/** The row's badge text, and whether the feature is read-only here. */
export function customFeatureBadge(
  row: CustomRow,
  catalog: readonly PluginManifest[] | undefined,
): { text: string; readOnly: boolean } {
  const params = row.feature.params;
  const availability = pluginAvailability(catalog, params);
  if (availability.state === "ready") {
    return { text: availability.manifest.title.toLowerCase(), readOnly: false };
  }
  if (availability.state === "loading") {
    return { text: params.plugin_id, readOnly: false };
  }
  return { text: `read-only · v${params.plugin_version}`, readOnly: true };
}

/** The read-only stamp the badge slot shows for a missing plugin. */
export function ReadOnlyBadge({
  row,
  index,
}: {
  row: CustomRow;
  index: number;
}) {
  const params = row.feature.params;
  return (
    <span
      className="flex shrink-0 items-center gap-1"
      title={`${params.plugin_id} v${params.plugin_version} is not installed here: the feature rebuilds from its stored members, read-only.`}
      data-testid={`feature-read-only-${index}`}
    >
      <Stamp tone="gauge">Read-only</Stamp>
      <span className="font-data text-2xs text-gauge">
        v{params.plugin_version}
      </span>
    </span>
  );
}
