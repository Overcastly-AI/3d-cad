/**
 * What the `/` search says to someone typing the name of a tool whose add-on
 * is off: where it is, and the way to turn it on. Not a command, so nothing
 * runs from here but the switch.
 */
import type { PluginManifest } from "../api/plugins";
import {
  CONSTRUCTION_ADDON,
  isAddonOn,
  namesAddonTool,
  namesHouseSet,
  toolBehindAddon,
} from "../features/addons";
import type { Addons } from "../settings/useAddons";
import { ADDON_ACTION, AddonLoadLine } from "./AddonLoadLine";

/** The button leaves with its line, so the search box takes the keyboard. */
const focusSearch = (button: HTMLElement) =>
  button.closest('[role="dialog"]')?.querySelector("input")?.focus();

export function AddonSearchLine({
  query,
  plugins,
  addons: { addons, loadFailed, loading, retry, set, saveError },
}: {
  query: string;
  plugins: readonly PluginManifest[] | undefined;
  addons: Addons;
}) {
  const found = toolBehindAddon(query, plugins, addons);
  const missing = loadFailed && namesAddonTool(query, plugins);
  const houseSetOn =
    namesHouseSet(query) && isAddonOn(addons, CONSTRUCTION_ADDON);
  if (found === null && !missing && !houseSetOn && saveError === null) {
    return null;
  }
  return (
    <div
      className="border-t border-hairline px-3 py-2 font-body text-xs text-gauge"
      data-testid="command-search-addon"
    >
      {saveError === null ? null : (
        <p role="alert" className="text-flag">
          {saveError}
        </p>
      )}
      {missing ? (
        <AddonLoadLine loading={loading} retry={retry} onRetry={focusSearch} />
      ) : null}
      {houseSetOn ? (
        <p role="status">
          House set is on the empty sheet of a part's drawing.
        </p>
      ) : null}
      {found === null ? null : (
        <p role="status">
          {found.tool} is in the {found.addon.title} add-on.{" "}
          <button
            type="button"
            onClick={(event) => {
              focusSearch(event.currentTarget);
              set([found.addon.id], true);
            }}
            className={ADDON_ACTION}
          >
            Turn on
          </button>
        </p>
      )}
    </div>
  );
}
