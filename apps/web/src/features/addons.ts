/**
 * What an add-on's switch decides (ADD-ONS): which tools are OFFERED. Every
 * surface that offers one (toolbar, search, right-click, Repeat) reads the
 * catalog through {@link offeredPlugins}; every surface that reads a stored
 * feature (tree, editor, cut list) takes the whole catalog, so a part never
 * depends on a switch.
 */
import type { AddonSetting } from "../api/addons";
import type { FeatureResponse } from "../api/parts";
import type { PluginManifest } from "../api/plugins";
import { buildTools, isCustomRow } from "./customFeature";

/** The add-on the house set in drawings comes with. */
export const CONSTRUCTION_ADDON = "construction";

export function isAddonOn(
  addons: readonly AddonSetting[] | undefined,
  id: string,
): boolean {
  return addons?.some((addon) => addon.id === id && addon.enabled) ?? false;
}

/** The catalog without the tools of add-ons that are off (or not known yet). */
export function offeredPlugins(
  catalog: readonly PluginManifest[] | undefined,
  addons: readonly AddonSetting[] | undefined,
): PluginManifest[] | undefined {
  return catalog?.filter(
    ({ addon }) =>
      addon === null || addon === undefined || isAddonOn(addons, addon.id),
  );
}

/** The add-ons that features in this part come from. */
export function addonsUsed(
  features: readonly FeatureResponse[],
  catalog: readonly PluginManifest[] | undefined,
): ReadonlySet<string> {
  const plugins = new Set(
    features.filter(isCustomRow).map((row) => row.feature.params.plugin_id),
  );
  const used = new Set<string>();
  for (const { id, addon } of catalog ?? []) {
    if (addon && plugins.has(id)) used.add(addon.id);
  }
  return used;
}

/**
 * The add-ons to offer on opening a part: it uses them, and the user has never
 * set their switch. Any answer sets it, so each is offered once.
 */
export function addonsToOffer(
  features: readonly FeatureResponse[],
  catalog: readonly PluginManifest[] | undefined,
  addons: readonly AddonSetting[] | undefined,
): AddonSetting[] {
  const used = addonsUsed(features, catalog);
  return (addons ?? []).filter(
    (addon) => used.has(addon.id) && !addon.enabled && !addon.chosen,
  );
}

/** House set is no plugin: it is a button on a drawing's empty sheet. */
const HOUSE_SET = "House set";

/** The words of a name typed in the search, or null while they are too few. */
function asksFor(query: string): ((title: string) => boolean) | null {
  const asked = query.trim().toLowerCase();
  if (asked.length < 3) return null;
  return (title) => title.toLowerCase().startsWith(asked);
}

export function namesHouseSet(query: string): boolean {
  return asksFor(query)?.(HOUSE_SET) ?? false;
}

/** Does this name a tool that comes with some add-on, on or off? */
export function namesAddonTool(
  query: string,
  catalog: readonly PluginManifest[] | undefined,
): boolean {
  const named = asksFor(query);
  if (named === null) return false;
  return (
    named(HOUSE_SET) ||
    buildTools(catalog).some(({ title, addon }) => addon && named(title))
  );
}

/** A tool the search was asked for by name whose add-on is off. */
export function toolBehindAddon(
  query: string,
  catalog: readonly PluginManifest[] | undefined,
  addons: readonly AddonSetting[] | undefined,
): { tool: string; addon: AddonSetting } | null {
  const named = asksFor(query);
  if (named === null) return null;
  const tools = [
    ...buildTools(catalog).map(({ title, addon }) => ({
      title,
      id: addon?.id,
    })),
    { title: HOUSE_SET, id: CONSTRUCTION_ADDON },
  ];
  for (const { title, id } of tools) {
    const off = addons?.find((addon) => addon.id === id && !addon.enabled);
    if (off !== undefined && named(title)) return { tool: title, addon: off };
  }
  return null;
}
