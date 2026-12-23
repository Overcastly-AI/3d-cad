/**
 * Delete (or Backspace) deletes the selected feature, from the tree or the
 * timeline (benchmark 2026-12, shaft 7). Split out of `PartPage.tsx`.
 */
import type { FeatureResponse } from "../../api/parts";
import { useGlobalKeys } from "../../lib/modalGate";
import { KEY_DELETE_FEATURE } from "../../shortcuts/registry";

/**
 * `active` is false while a command is open or a sketch is drawn: the key then
 * belongs to the command's own fields and picks.
 */
export function useDeleteFeatureKey({
  active,
  selectedFeatureId,
  features,
  deleteFeatureFromKey,
}: {
  active: boolean;
  selectedFeatureId: string | null;
  features: readonly FeatureResponse[];
  deleteFeatureFromKey: (feature: FeatureResponse) => void;
}): void {
  useGlobalKeys(
    "delete the selected feature",
    active && selectedFeatureId !== null
      ? (event: KeyboardEvent) => {
          if (event.key !== KEY_DELETE_FEATURE && event.key !== "Backspace") {
            return;
          }
          if (event.metaKey || event.ctrlKey || event.altKey) return;
          const feature = features.find((f) => f.id === selectedFeatureId);
          if (feature === undefined) return;
          event.preventDefault();
          deleteFeatureFromKey(feature);
        }
      : null,
  );
}
