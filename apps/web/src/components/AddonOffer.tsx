/**
 * The add-ons' quiet line over the browser (design 7c): what a part uses that
 * the user has never switched, and what could not be loaded or saved. Turn on
 * and the close button both answer the offer for good; the part itself works
 * the same either way.
 */
import { CloseIcon } from "@loft/design";

import type { FeatureResponse } from "../api/parts";
import type { PluginManifest } from "../api/plugins";
import { addonsToOffer } from "../features/addons";
import { listPhrase } from "../lib/listPhrase";
import { useAddons } from "../settings/useAddons";
import { ADDON_ACTION, AddonLoadLine } from "./AddonLoadLine";

const LINE =
  "flex items-center gap-2 border-b border-hairline py-1 pr-1 pl-3 font-body text-xs text-mist";

/** The line leaves once it is answered, so the tree's row takes the keyboard. */
const focusTree = () =>
  document
    .querySelector<HTMLElement>('[role="tree"] [role="treeitem"][tabindex="0"]')
    ?.focus();

function Close({
  label,
  title,
  onClick,
  testId,
}: {
  label: string;
  title?: string;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        focusTree();
        onClick();
      }}
      aria-label={label}
      title={title}
      className="flex h-6 w-6 shrink-0 items-center justify-center text-gauge hover:text-mist focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
      data-testid={testId}
    >
      <CloseIcon size={12} />
    </button>
  );
}

export function AddonOffer({
  features,
  plugins,
}: {
  features: readonly FeatureResponse[];
  plugins: readonly PluginManifest[] | undefined;
}) {
  const {
    addons,
    loadFailed,
    loading,
    retry,
    set,
    saveError,
    dismissSaveError,
  } = useAddons();
  const offered = addonsToOffer(features, plugins, addons);
  const ids = offered.map((addon) => addon.id);
  const names = listPhrase(offered.map((addon) => addon.title));
  return (
    <>
      {loadFailed ? (
        <div className={LINE} data-testid="addons-load-failed">
          <span className="min-w-0 grow">
            <AddonLoadLine
              loading={loading}
              retry={retry}
              onRetry={focusTree}
            />
          </span>
        </div>
      ) : null}
      {saveError === null ? null : (
        <div className={LINE}>
          <p
            role="alert"
            className="min-w-0 grow text-flag"
            data-testid="addon-save-failed"
          >
            {saveError}
          </p>
          <Close
            label="Dismiss"
            onClick={dismissSaveError}
            testId="addon-save-failed-dismiss"
          />
        </div>
      )}
      {offered.length === 0 ? null : (
        <div role="status" className={LINE} data-testid="addon-offer">
          <span className="min-w-0 grow">
            This part uses {names} tools.{" "}
            <button
              type="button"
              onClick={() => {
                focusTree();
                set(ids, true);
              }}
              aria-label={`Turn on ${names}`}
              className={ADDON_ACTION}
              data-testid="addon-offer-accept"
            >
              Turn on
            </button>
          </span>
          <Close
            label={`Leave ${names} off`}
            title="Leave off. Add-ons are in Settings."
            onClick={() => set(ids, false)}
            testId="addon-offer-dismiss"
          />
        </div>
      )}
    </>
  );
}
