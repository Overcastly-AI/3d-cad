/**
 * What the `/` search says to someone typing the name of a tool whose add-on
 * is off: where it is, and the way to turn it on. Not a command, so nothing
 * runs from here but the switch.
 */
import type { AddonSetting } from "../api/addons";
import type { PluginManifest } from "../api/plugins";
import { toolBehindAddon } from "../features/addons";

export function AddonSearchLine({
  query,
  plugins,
  addons,
  onTurnOn,
}: {
  query: string;
  plugins: readonly PluginManifest[] | undefined;
  addons: readonly AddonSetting[] | undefined;
  onTurnOn: (id: string) => void;
}) {
  const found = toolBehindAddon(query, plugins, addons);
  if (found === null) return null;
  return (
    <p
      className="border-t border-hairline px-3 py-2 font-body text-xs text-gauge"
      role="status"
      data-testid="command-search-addon"
    >
      {found.tool} is in the {found.addon.title} add-on.{" "}
      <button
        type="button"
        onClick={() => onTurnOn(found.addon.id)}
        className="min-h-target-dense px-1 font-semibold text-brass hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
      >
        Turn on
      </button>
    </p>
  );
}
