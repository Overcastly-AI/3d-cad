/**
 * Editing a feature shows the part as it was just before it (`editPreview`).
 * One line says where the rest went; OK or Cancel closes the edit and brings
 * the features and this line's absence back together.
 */
import type { FeatureTreeResponse } from "../../api/parts";
import { RailDock } from "../../components/ChromeRail";
import { laterFeatures } from "../../features/editCatalog";

export function LaterFeaturesNote({
  tree,
  editedFeatureId,
}: {
  tree: FeatureTreeResponse | undefined;
  /** The feature whose input body is drawn, or null when the whole part is. */
  editedFeatureId: string | null;
}) {
  const features = tree?.features ?? [];
  const edited = features.find((f) => f.id === editedFeatureId);
  // A suppressed feature was not on screen, so it is not hidden by the edit.
  const hidden = laterFeatures(features, editedFeatureId).filter(
    (f) => f.feature.suppressed !== true,
  );
  if (edited === undefined || hidden.length === 0) return null;
  return (
    <RailDock side="left">
      <p
        role="status"
        data-testid="later-features-hidden"
        className="rounded-sm border border-hairline bg-anvil px-3 py-2 font-body text-xs text-mist"
      >
        Features after {edited.name} are hidden while you edit it.
      </p>
    </RailDock>
  );
}
