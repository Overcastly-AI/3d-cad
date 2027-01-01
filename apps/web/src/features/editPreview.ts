/**
 * EDIT FEATURE SHOWS THE INPUT BODY (FILLET-EDIT-REPICK), as Fusion 360's Edit
 * Feature and SolidWorks' both do: while a feature is being edited, the viewport
 * shows the body the feature is BUILT ON, which is the body its picks live on,
 * and the timeline shows its stop just before the feature. At the tip the edges
 * a fillet rounded are gone, and the top face may belong to a LATER boss: a hole
 * re-picked onto that one names a face that does not exist at its own step, so
 * the repair never took. So every kind of edit does it, not a list of them.
 *
 * This is a VIEW, never a write. The first cut moved the persisted rollback
 * bar, and a reload, crash or closed tab mid-edit then left the part rolled
 * back, so drawings, assemblies and exports quietly used the partial body (a
 * blocking review finding on aa445e5). The input body now comes from a
 * read-only evaluation cut off before the feature, and the stop on the
 * timeline is a display of the same fact. The stored bar is untouched; the
 * timeline's own travel stop and TO TIP are still the only writers.
 */
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import {
  evaluatePart,
  type EvaluateTreeResult,
  type FeatureTreeResponse,
} from "../api/parts";
import { linkValues } from "./linkValues";

/**
 * Where the timeline's stop reads while `featureId` is edited: the feature
 * right before it (a stop names the LAST INCLUDED feature). Undefined when the
 * feature is unknown or first, which has no input body to show.
 */
export function editPreviewStop(
  features: FeatureTreeResponse["features"],
  featureId: string,
): string | undefined {
  const at = features.findIndex((feature) => feature.id === featureId);
  if (at <= 0) return undefined;
  return features[at - 1]?.id;
}

/**
 * The tree AS DISPLAYED while an edit previews its input body: the stop at
 * `stopId` and every feature after it marked rolled back. Display only. It is
 * handed to the timeline, never to anything that evaluates, exports or
 * writes, and the stored stop is not consulted: an edit of a feature the
 * user had rolled back shows the stop just before that feature, as Fusion
 * moves its marker to the feature being edited.
 */
export function previewTree(
  tree: FeatureTreeResponse,
  stopId: string,
): FeatureTreeResponse {
  const at = tree.features.findIndex((feature) => feature.id === stopId);
  if (at < 0) return tree;
  return {
    ...tree,
    rollback_feature_id: stopId,
    features: tree.features.map((feature, index) =>
      feature.rolled_back === index > at
        ? feature
        : { ...feature, rolled_back: index > at },
    ),
  };
}

/**
 * The preview's query key. It carries the part's REAL tree version over a
 * PARTIAL body, so it must never be (or overwrite) the full evaluation's key,
 * `["evaluate", partId, treeVersion]`, or the whole part could later draw as
 * the pre-fillet body. It lives under that prefix only so invalidations of
 * the part's evaluation reach it too.
 */
export function editPreviewKey(
  partId: string,
  treeVersion: number | undefined,
  beforeFeatureId: string | null,
  /** The part's `linkValues`: they change without a new version. */
  links: string | null = null,
): readonly unknown[] {
  return [
    "evaluate",
    partId,
    treeVersion,
    { before: beforeFeatureId, ...(links === null ? {} : { links }) },
  ];
}

/** What `useEditPreview` needs to know about the open editor. */
export interface PreviewedEditor {
  /** The editor's kind, or "sketch" for a saved sketch open in the sketcher. */
  kind: string;
  mode: "create" | "edit";
  featureId?: string;
}

/**
 * The body an open editor's picks come from.
 *
 * - `tip`: nothing is being edited, so the whole part.
 * - `loading`: the body before the feature is on its way. Nothing is offered:
 *   the body still on screen is the tip.
 * - `ready`: the body before the feature is known, and the one to draw. It is
 *   on screen once its mesh has parsed (`routes/part/bodyOverlay`).
 * - `none`: no body comes before the feature. The tip stays drawn and nothing
 *   on it may be picked.
 * - `failed`: the body before the feature could not be read.
 */
export type PickBodyState = "tip" | "loading" | "ready" | "none" | "failed";

export interface EditPreview {
  /** The input body's mesh while an edit previews it, else null. */
  inputMeshGlbId: string | null;
  /** The input body's evaluation while an edit previews it, else null. */
  input: EvaluateTreeResult | null;
  /** The tree as the timeline shows it (the stored tree when not previewing). */
  displayTree: FeatureTreeResponse | undefined;
  /** The feature whose input body is DRAWN, or null when the tip is. */
  drawnBeforeId: string | null;
  pickBody: PickBodyState;
}

/**
 * The feature whose input body an open editor asks for, or null. A sketch with
 * nothing after it asks for none: the tip IS the body before it, and the
 * sketcher saves on every change.
 */
export function editedFeatureId(
  features: FeatureTreeResponse["features"],
  editor: PreviewedEditor | null,
): string | null {
  if (editor === null || editor.mode !== "edit") return null;
  const id = editor.featureId;
  if (id === undefined) return null;
  if (editor.kind === "sketch" && features.at(-1)?.id === id) return null;
  return id;
}

/**
 * The read-only input-body evaluation for an open Edit, and the timeline's
 * display of it. Keyed under `["evaluate", partId]`, so every invalidation of
 * the part's evaluation (a write, an evicted mesh) refreshes it too. Until it
 * lands, or if it fails, the tip stays on screen, the timeline reads the
 * stored stop, and `pickBody` says nothing may be picked.
 */
export function useEditPreview(
  partId: string,
  tree: FeatureTreeResponse | undefined,
  editor: PreviewedEditor | null,
): EditPreview {
  const featureId = editedFeatureId(tree?.features ?? [], editor);
  const stop =
    featureId === null || tree === undefined
      ? undefined
      : editPreviewStop(tree.features, featureId);
  const previewed = stop === undefined ? null : featureId;
  const inputBody = useQuery({
    queryKey: editPreviewKey(
      partId,
      tree?.tree_version,
      previewed,
      linkValues(tree?.features ?? []),
    ),
    queryFn: ({ signal }) =>
      evaluatePart(partId, undefined, previewed as string, signal),
    enabled: previewed !== null,
    staleTime: Infinity,
    retry: false,
    // The sketcher saves on every change, and each save is a new version: hold
    // the SAME feature's input body meanwhile, or the tip would flash back.
    placeholderData: (previous, query) => {
      const key = query?.queryKey;
      const scope = key?.[3] as { before: string | null } | undefined;
      return key?.[1] === partId && scope?.before === previewed
        ? previous
        : undefined;
    },
  });
  const input = previewed !== null ? (inputBody.data ?? null) : null;
  const inputMeshGlbId = input?.mesh_glb_id ?? null;
  const displayTree = useMemo(
    () =>
      inputMeshGlbId !== null && stop !== undefined && tree !== undefined
        ? previewTree(tree, stop)
        : tree,
    [inputMeshGlbId, stop, tree],
  );
  let pickBody: PickBodyState = "ready";
  if (featureId === null) pickBody = "tip";
  else if (tree === undefined) pickBody = "loading";
  else if (previewed === null) pickBody = "none";
  else if (inputBody.isError) pickBody = "failed";
  else if (input === null) pickBody = "loading";
  else if (inputMeshGlbId === null) pickBody = "none";
  return {
    inputMeshGlbId,
    input,
    displayTree,
    drawnBeforeId: inputMeshGlbId === null ? null : previewed,
    pickBody,
  };
}
