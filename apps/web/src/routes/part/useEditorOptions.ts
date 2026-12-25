/**
 * The feature catalog as an open editor offers it: everything while creating,
 * only what comes before the feature while editing (`features/editCatalog`).
 */
import { useMemo } from "react";

import type { EvaluateTreeResult } from "../../api/parts";
import { earlier, editCatalog } from "../../features/editCatalog";
import type { OpenEditor } from "./openEditor";
import type { FeatureCatalog } from "./useFeatureCatalog";

type Offered = Pick<
  FeatureCatalog,
  | "features"
  | "bodies"
  | "bodyNaming"
  | "datumPlaneOptions"
  | "sketchProfiles"
  | "closedProfiles"
  | "axesByProfile"
  | "pathsByProfile"
  | "edgeFlangeOpts"
  | "smDefaults"
  | "cutBodiesByFeature"
>;

export function useEditorOptions(
  editor: OpenEditor | null,
  catalog: Offered,
  /** The evaluation of the body before the feature, once it has landed. */
  inputEvaluation: EvaluateTreeResult | null,
): Offered {
  const editedId =
    editor !== null && editor.mode === "edit"
      ? (editor.featureId ?? null)
      : null;
  return useMemo(() => {
    if (editedId === null) return catalog;
    const { before, bodies, datumPlaneOptions } = editCatalog(
      catalog,
      catalog.features,
      editedId,
      inputEvaluation === null ? null : (inputEvaluation.bodies ?? []),
      catalog.bodyNaming,
    );
    return {
      ...catalog,
      bodies,
      datumPlaneOptions,
      sketchProfiles: earlier(catalog.sketchProfiles, before),
      closedProfiles: earlier(catalog.closedProfiles, before),
      pathsByProfile: Object.fromEntries(
        Object.entries(catalog.pathsByProfile).map(([id, paths]) => [
          id,
          earlier(paths, before),
        ]),
      ),
      edgeFlangeOpts: earlier(catalog.edgeFlangeOpts, before),
    };
  }, [catalog, editedId, inputEvaluation]);
}
