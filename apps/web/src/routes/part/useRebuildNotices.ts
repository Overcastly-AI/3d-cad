/**
 * Rebuild notices at the editor seat and the sketch-count gates.
 * Split out of `PartPage.tsx` (SPLIT-PARTPAGE); behaviour unchanged.
 */

import { useMemo } from "react";

import { friendlyFeatureError } from "../../features/featureErrors";
import type { PartDocument } from "./usePartDocument";
import type { PartBody } from "./usePartBody";
import type { FeatureCatalog } from "./useFeatureCatalog";

type RebuildNoticesParams = Pick<PartDocument, "evaluation"> &
  Pick<PartBody, "editor"> &
  Pick<FeatureCatalog, "sketchProfiles">;

export function useRebuildNotices({
  evaluation,
  editor,
  sketchProfiles,
}: RebuildNoticesParams) {
  // The rebuild error of the SWEEP being edited, in the tree's friendly copy,
  // shown inside its editor (TWIST-TO-SWEEP): a twist refused for its path
  // (`twist_path_unsupported`) or for its cost (`twist_failed`) is cured by a
  // control in that editor, so the reason reads next to the control.
  const sweepRebuildError = useMemo<string | null>(() => {
    if (editor === null || editor.kind !== "sweep") return null;
    if (editor.mode !== "edit" || editor.featureId === undefined) return null;
    const result = evaluation.data?.features.find(
      (f) => f.feature_id === editor.featureId,
    );
    if (result === undefined || result.status !== "error") return null;
    if (result.error == null) return null;
    return friendlyFeatureError(
      result.error.code,
      result.error.message,
      "sweep",
    );
  }, [editor, evaluation.data]);

  // A solved sketch must exist before an extrude or revolve can consume one.
  const hasSolvedSketch =
    sketchProfiles.length > 0 &&
    (evaluation.data?.features.some(
      (f) => f.status === "ok" && f.data?.kind === "solved_sketch",
    ) ??
      false);
  // A sweep needs TWO sketch features to reference (a profile + a path), both
  // solved so their wires exist — hence ≥2 sketches AND a solve has landed.
  const canSweep = sketchProfiles.length >= 2 && hasSolvedSketch;
  // A loft blends through ≥2 ordered section sketches — the same gate as sweep
  // (two sketch features must exist and a solve must have produced their wires).
  const canLoft = sketchProfiles.length >= 2 && hasSolvedSketch;
  // A solved 3D sketch's lines are pipe paths too (SKETCH-3D).
  const hasSolvedSketch3D =
    evaluation.data?.features.some(
      (f) => f.status === "ok" && f.data?.kind === "solved_sketch_3d",
    ) ?? false;
  return {
    hasSolvedSketch3D,
    sweepRebuildError,
    hasSolvedSketch,
    canSweep,
    canLoft,
  };
}

export type RebuildNotices = ReturnType<typeof useRebuildNotices>;
