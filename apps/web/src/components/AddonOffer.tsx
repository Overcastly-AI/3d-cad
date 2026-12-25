/**
 * One quiet line over the browser when a part uses an add-on the user has
 * never switched (design 7c). Turn on and the close button both answer it for
 * good; the part itself works the same either way.
 */
import { CloseIcon } from "@loft/design";

import type { FeatureResponse } from "../api/parts";
import type { PluginManifest } from "../api/plugins";
import { addonsToOffer } from "../features/addons";
import { useAddons } from "../settings/useAddons";

export function AddonOffer({
  features,
  plugins,
}: {
  features: readonly FeatureResponse[];
  plugins: readonly PluginManifest[] | undefined;
}) {
  const { addons, set } = useAddons();
  const offered = addonsToOffer(features, plugins, addons);
  if (offered.length === 0) return null;
  const names = offered.map((addon) => addon.title).join(" and ");
  const answer = (enabled: boolean) => () =>
    offered.forEach((addon) => set(addon.id, enabled));
  return (
    <div
      role="status"
      className="flex items-center gap-2 border-b border-hairline py-1 pr-1 pl-3 font-body text-xs text-mist"
      data-testid="addon-offer"
    >
      <span className="min-w-0 grow">
        This part uses {names} tools.{" "}
        <button
          type="button"
          onClick={answer(true)}
          aria-label={`Turn on ${names}`}
          className="min-h-target-dense px-1 font-semibold text-brass hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
          data-testid="addon-offer-accept"
        >
          Turn on
        </button>
      </span>
      <button
        type="button"
        onClick={answer(false)}
        aria-label={`Leave ${names} off`}
        title="Leave off. Add-ons are in Settings."
        className="flex h-6 w-6 shrink-0 items-center justify-center text-gauge hover:text-mist focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
        data-testid="addon-offer-dismiss"
      >
        <CloseIcon size={12} />
      </button>
    </div>
  );
}
