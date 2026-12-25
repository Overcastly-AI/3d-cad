/** A feature's right-click menu: one for its browser row and timeline mark. */
import { ContextMenu } from "@loft/design";

import type { FeatureResponse } from "../../api/parts";
import type { SketchPlaneSpec } from "../../sketch/plane";
import { featureMenuSections } from "./browserMenus";
import type { FeatureCatalog } from "./useFeatureCatalog";
import type { EditorSeat } from "./useEditorSeat";
import type { FeatureOpeners } from "./useFeatureOpeners";
import type { PartDocument } from "./usePartDocument";
import type { TimelineHistory } from "./useTimelineHistory";
import type { TreeActions } from "./useTreeActions";

export function FeatureMenu({
  partDocument,
  treeActions,
  editorSeat,
  featureCatalog,
  featureOpeners,
  timelineHistory,
  hasBody,
  selectFeature,
  startSketchOn,
}: {
  partDocument: Pick<PartDocument, "tree" | "mode">;
  treeActions: Pick<
    TreeActions,
    | "treeMenu"
    | "setTreeMenu"
    | "setRenamingId"
    | "toggleSuppress"
    | "suppressingId"
    | "requestDeleteFeature"
    | "deletingId"
    | "updatePlugins"
  >;
  editorSeat: Pick<EditorSeat, "setSelectedFeatureId" | "rollbackBusy">;
  featureCatalog: Pick<FeatureCatalog, "closedProfiles" | "specFromPlaneRef">;
  featureOpeners: Pick<FeatureOpeners, "openScopedVerb" | "openCreateExtrude">;
  timelineHistory: Pick<TimelineHistory, "moveRollback" | "historyStep">;
  hasBody: boolean;
  selectFeature: (feature: FeatureResponse) => void;
  startSketchOn: (plane: SketchPlaneSpec) => void;
}) {
  const { treeMenu, setTreeMenu } = treeActions;
  if (treeMenu === null) return null;
  const { feature } = treeMenu;
  const tree = partDocument.tree.data;
  const plane =
    feature.feature.type === "datum"
      ? featureCatalog.specFromPlaneRef({
          kind: "feature",
          feature_id: feature.id,
        })
      : null;
  return (
    <ContextMenu
      open
      x={treeMenu.x}
      y={treeMenu.y}
      aria-label={`Actions for ${feature.name}`}
      data-testid="tree-context-menu"
      sections={featureMenuSections(feature, {
        features: tree?.features ?? [],
        rollbackId: tree?.rollback_feature_id ?? null,
        rollbackBlocked:
          editorSeat.rollbackBusy || timelineHistory.historyStep !== null
            ? "The timeline is already moving"
            : undefined,
        hasBody,
        sketching: partDocument.mode !== "off",
        deletingId: treeActions.deletingId,
        suppressingId: treeActions.suppressingId,
        closedProfileIds: new Set(
          featureCatalog.closedProfiles.map((profile) => profile.id),
        ),
        moves: treeMenu.moves,
        edit: selectFeature,
        rename: (row) => {
          editorSeat.setSelectedFeatureId(row.id);
          treeActions.setRenamingId(row.id);
        },
        toggleSuppress: treeActions.toggleSuppress,
        requestDelete: treeActions.requestDeleteFeature,
        openScopedVerb: featureOpeners.openScopedVerb,
        updatePlugins: treeActions.updatePlugins,
        moveRollback: timelineHistory.moveRollback,
        extrude: featureOpeners.openCreateExtrude,
        sketchOn: plane === null ? undefined : () => startSketchOn(plane),
      })}
      onClose={() => setTreeMenu(null)}
    />
  );
}
