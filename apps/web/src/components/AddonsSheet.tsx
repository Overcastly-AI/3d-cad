/**
 * Settings > Add-ons: the sets of tools you can have in the toolbar, each with
 * its name, one line on what it adds, and a switch (design 7a). The list is
 * the server's, so an add-on added there appears here by itself.
 */
import { Switch } from "@loft/design";
import { useEffect } from "react";

import { useAddons } from "../settings/useAddons";
import { AddonLoadLine } from "./AddonLoadLine";

export function AddonsSheet() {
  const {
    addons,
    loadFailed,
    loading,
    retry,
    set,
    saveError,
    dismissSaveError,
  } = useAddons();
  // Said here, so not again in the next part that is opened.
  useEffect(() => dismissSaveError, []);
  return (
    <section
      className="min-w-0 grow border border-hairline bg-anvil text-mist"
      aria-labelledby="addons-heading"
      data-testid="addons-sheet"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-hairline px-4 py-3">
        <h2
          id="addons-heading"
          className="font-display text-2xs uppercase tracking-[0.2em] text-gauge"
        >
          Add-ons
        </h2>
        <span className="font-display text-2xs uppercase tracking-[0.14em] text-gauge">
          Saved to your account
        </span>
      </header>
      <p className="px-4 pt-4 font-body text-sm text-gauge">
        Turning an add-on off hides its tools. Parts made with it still open,
        rebuild and edit.
      </p>
      {addons === undefined ? (
        <p
          className="p-4 font-body text-sm text-gauge"
          role={loadFailed ? undefined : "status"}
          data-testid="addons-status"
        >
          {loadFailed ? (
            <AddonLoadLine loading={loading} retry={retry} />
          ) : (
            "Loading add-ons…"
          )}
        </p>
      ) : (
        <ul className="px-4 pb-2">
          {addons.map((addon) => (
            <li
              key={addon.id}
              className="flex items-start justify-between gap-6 border-b border-hairline py-4 last:border-b-0"
              data-testid={`addon-${addon.id}`}
            >
              <div className="min-w-0">
                <h3 className="font-body text-md font-semibold text-mist">
                  {addon.title}
                </h3>
                <p
                  id={`addon-${addon.id}-about`}
                  className="mt-0.5 max-w-prose font-body text-sm text-gauge"
                >
                  {addon.description}
                </p>
              </div>
              <Switch
                label={addon.title}
                checked={addon.enabled}
                onChange={(enabled) => set([addon.id], enabled)}
                aria-describedby={`addon-${addon.id}-about`}
                data-testid={`addon-switch-${addon.id}`}
              />
            </li>
          ))}
        </ul>
      )}
      {saveError === null ? null : (
        <p
          className="border-t border-hairline px-4 py-3 font-body text-sm text-flag"
          role="alert"
          data-testid="addons-save-error"
        >
          {saveError}
        </p>
      )}
    </section>
  );
}
