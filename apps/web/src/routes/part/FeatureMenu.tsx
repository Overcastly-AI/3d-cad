/** A feature's right-click menu: one for its browser row and timeline mark. */
import { useCallback, useEffect } from "react";

import type { FeatureResponse } from "../../api/parts";
import { RightClickMenu } from "../../components/RightClickMenu";
import type { SketchPlaneSpec } from "../../sketch/plane";
import { usePartViewStore } from "../../viewport/partView";
import { featureMenu } from "./browserMenus";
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
  const tree = partDocument.tree.data;
  // The rows follow the part while the menu is open: found by id, never kept.
  usePartViewStore();
  const feature = tree?.features.find((f) => f.id === treeMenu?.featureId);
  const gone = treeMenu !== null && feature === undefined;
  useEffect(() => {
    if (gone) setTreeMenu(null);
  }, [gone, setTreeMenu]);
  const close = useCallback(() => setTreeMenu(null), [setTreeMenu]);
  if (treeMenu === null || feature === undefined) return null;
  const plane =
    feature.feature.type === "datum"
      ? featureCatalog.specFromPlaneRef({
          kind: "feature",
          feature_id: feature.id,
        })
      : null;
  const rows = featureMenu(feature, {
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
  });
  return (
    <RightClickMenu
      x={treeMenu.x}
      y={treeMenu.y}
      touch={treeMenu.touch}
      heading={rows.heading}
      aria-label={feature.name}
      data-testid="tree-context-menu"
      sections={rows.sections}
      onClose={close}
    />
  );
}
