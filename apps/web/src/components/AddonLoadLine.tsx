/** The add-ons could not be loaded, so their tools are missing: try again. */
import type { Addons } from "../settings/useAddons";

export const ADDON_ACTION =
  "min-h-target-dense px-1 font-semibold text-brass hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass";

export const ADDONS_NOT_LOADED = "Add-ons couldn't be loaded.";

export function AddonLoadLine({
  loading,
  retry,
  onRetry,
}: Pick<Addons, "loading" | "retry"> & {
  /** Where the keyboard goes: the button is gone once they load. */
  onRetry?: (button: HTMLElement) => void;
}) {
  return (
    <>
      <span role="alert">
        {loading ? "Loading add-ons…" : ADDONS_NOT_LOADED}
      </span>{" "}
      {loading ? null : (
        <button
          type="button"
          onClick={(event) => {
            onRetry?.(event.currentTarget);
            retry();
          }}
          className={ADDON_ACTION}
          data-testid="addons-retry"
        >
          Try again
        </button>
      )}
    </>
  );
}
