/** Says to Render whether the part on screen is the one the user asked for. */
import type { BuildActivity } from "../../features/partBuild";
import { usePublishModelState } from "../../viewport/render/modelState";
import type { PartBody } from "./usePartBody";
import type { PartDocument } from "./usePartDocument";
import { useOnScreen } from "./bodyOverlay";

export function usePublishPartModel({
  activity,
  writing,
  tree,
  evaluation,
  body,
  viewMeshGlbId,
  retry,
}: Pick<PartDocument, "tree" | "evaluation"> &
  Pick<PartBody, "body" | "viewMeshGlbId"> & {
    activity: BuildActivity;
    /** A change of the tree, a material or an appearance is being stored. */
    writing: boolean;
    retry: () => Promise<unknown>;
  }): void {
  const drawn = useOnScreen(viewMeshGlbId);
  const failed =
    tree.isError ||
    evaluation.isError ||
    activity === "mesh-error" ||
    body.isError;
  const rebuilding =
    writing ||
    tree.isFetching ||
    evaluation.isFetching ||
    body.isFetching ||
    activity === "solving" ||
    activity === "regenerating" ||
    // Fetched, but not yet parsed and drawn.
    (!failed && viewMeshGlbId !== null && !drawn);
  usePublishModelState({ rebuilding, failed }, retry);
}
