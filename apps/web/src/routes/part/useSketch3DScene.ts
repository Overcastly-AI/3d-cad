/**
 * The 3D sketches the viewport draws, and the snap targets of the open 3D
 * sketch editor (SKETCH-3D). Runs outside the r3f Canvas (it queries the
 * body's overlay for model vertices); `Sketch3DSceneLayer` draws the result.
 */
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { bodyOverlayQuery } from "./bodyOverlay";
import type { FeatureResponse } from "../../api/parts";
import { sketch3DLayers, solvedSketch3DMap } from "../../features/sketch3d";
import {
  type FlatSketchLayer,
  snapTargets,
} from "../../features/sketch3dSnaps";
import type { SolvedSketchLayer } from "../../viewport/SketchScene";
import type { OpenEditor } from "./openEditor";

export function useSketch3DScene({
  partId,
  features,
  results,
  editor,
  solved,
  treeVersion,
  meshGlbId,
  drawnBeforeId,
  picksReady,
  anchorFeatureId,
}: {
  partId: string;
  features: readonly FeatureResponse[];
  results: readonly { feature_id: string; data?: unknown }[] | undefined;
  editor: OpenEditor | null;
  solved: readonly SolvedSketchLayer[];
  treeVersion: number | undefined;
  meshGlbId: string | null;
  /** The feature whose input body is drawn, or null for the tip. */
  drawnBeforeId: string | null;
  /** The body picks come from is the one drawn (`usePickOverlays`). */
  picksReady: boolean;
  /** The last body-affecting feature before the sketch: a vertex's anchor. */
  anchorFeatureId: string | null;
}) {
  const editing = editor?.kind === "sketch3d";
  const solved3d = useMemo(() => solvedSketch3DMap(results), [results]);
  const layers = useMemo(
    () => sketch3DLayers(features, solved3d),
    [features, solved3d],
  );
  const overlay = useQuery({
    ...bodyOverlayQuery(partId, treeVersion, meshGlbId, drawnBeforeId),
    enabled: editing && picksReady,
  });
  const edges = picksReady ? (overlay.data?.edges ?? null) : null;
  const targets = useMemo(() => {
    if (!editing) return [];
    // Only what comes BEFORE the sketch can be referenced (a later feature
    // is a forward reference the write refuses).
    const index =
      editor.featureId === undefined
        ? features.length
        : features.findIndex((f) => f.id === editor.featureId);
    const before = features.slice(0, Math.max(0, index));
    const names = new Map(before.map((f) => [f.id, f.name] as const));
    const flat: FlatSketchLayer[] = solved
      .filter((layer) => names.has(layer.featureId))
      .map((layer) => ({
        featureId: layer.featureId,
        name: names.get(layer.featureId) ?? "",
        basis: layer.basis,
        entities: layer.entities,
      }));
    return snapTargets({
      flat,
      sketches3d: layers.filter((layer) => names.has(layer.featureId)),
      edges,
      anchorId: anchorFeatureId,
    });
  }, [editing, editor, features, solved, layers, edges, anchorFeatureId]);
  return { layers, targets };
}
