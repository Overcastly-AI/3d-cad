/**
 * What is written under a feature's row, and only when something is wrong:
 * why it failed with the repair beside it, a picked edge or a projected line
 * that moved, and another failure that may be the cause.
 */
import { Button, Notice } from "@loft/design";
import type { ReactNode } from "react";

import type { FeatureResponse, FeatureResult } from "../../api/parts";
import {
  friendlyFeatureError,
  KEEP_AS_ONE_BODY_ACTION,
  offersBooleanDisjointRecovery,
  offersRepickFace,
  REPICK_FACE_ACTION,
} from "../../features/featureErrors";
import { dependentsNote, type PartBuild } from "../../features/partBuild";
import {
  featureWarning,
  movedEdgeWarning,
} from "../../features/subshapeResolution";
import { MovedEdgeNotice } from "../MovedEdgeNotice";

export interface FeatureRepairs {
  /** Re-run a boolean that left separate pieces, keeping them as one body. */
  onKeepAsOneBody?: ((feature: FeatureResponse) => void) | undefined;
  recoveringDisjoint?: boolean | undefined;
  onRepickFace?: ((feature: FeatureResponse) => void) | undefined;
  onRepickEdges?: ((feature: FeatureResponse) => void) | undefined;
  /** Notices the user dismissed, by their key. */
  dismissedWarnings?: ReadonlySet<string> | undefined;
  onDismissWarning?: ((key: string) => void) | undefined;
}

/** Failures whose cure is in the sketch the feature is built from. */
const CURED_IN_THE_SKETCH = new Set([
  "profile_not_closed",
  "axis_intersects_profile",
]);

export function FeatureNotes({
  feature,
  index,
  features,
  sketch,
  result,
  build,
  repairs,
  onEdit,
}: {
  feature: FeatureResponse;
  index: number;
  features: readonly FeatureResponse[];
  /** The one sketch under this feature, if it has just one. */
  sketch: FeatureResponse | undefined;
  result: FeatureResult | undefined;
  build: PartBuild;
  repairs: FeatureRepairs;
  onEdit: (feature: FeatureResponse) => void;
}) {
  const {
    onKeepAsOneBody,
    recoveringDisjoint = false,
    onRepickFace,
    onRepickEdges,
    dismissedWarnings,
    onDismissWarning,
  } = repairs;
  const error = result?.status === "error" ? result.error : undefined;
  const moved =
    onRepickEdges === undefined
      ? null
      : movedEdgeWarning(feature, features, result);
  const lost = featureWarning(feature, result);
  const asked = (warning: { key: string } | null) =>
    warning !== null && !(dismissedWarnings?.has(warning.key) ?? false);
  const waiting = build.waiting.some((row) => row.id === feature.id);
  const suspect = waiting
    ? undefined
    : build.failures.find(
        (f) =>
          f.id === result?.error?.upstream_feature_id && f.id !== feature.id,
      );
  // With one failure the pinned notice already says who waits for it.
  const dependents =
    build.failures.length > 1 ? dependentsNote(build, feature.id) : null;

  return (
    <>
      {error ? (
        <li
          role="alert"
          className="my-1 ml-[38px] mr-3 scroll-my-6 border-l-2 border-flag pl-2.5 font-body text-xs text-mist"
          data-testid={`feature-error-${index}`}
          data-error-code={error.code}
          data-note-for={feature.id}
        >
          {friendlyFeatureError(
            error.code,
            error.message,
            feature.feature.type,
          )}
          {sketch !== undefined && CURED_IN_THE_SKETCH.has(error.code) ? (
            <>
              {" "}
              <button
                type="button"
                className="font-medium text-brass hover:text-brass-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
                data-testid={`feature-edit-sketch-${index}`}
                onClick={() => onEdit(sketch)}
              >
                Edit sketch
              </button>
            </>
          ) : null}
          {onKeepAsOneBody !== undefined &&
          offersBooleanDisjointRecovery(feature, error.code) ? (
            <div>
              <Button
                variant="ghost"
                className="mt-1.5 py-0.5 text-xs"
                disabled={recoveringDisjoint}
                aria-busy={recoveringDisjoint}
                data-testid={`feature-recover-disjoint-${index}`}
                onClick={() => onKeepAsOneBody(feature)}
              >
                {recoveringDisjoint ? "Combining…" : KEEP_AS_ONE_BODY_ACTION}
              </Button>
            </div>
          ) : null}
          {onRepickFace !== undefined &&
          offersRepickFace(feature, error.code) ? (
            <div>
              <Button
                variant="ghost"
                className="mt-1.5 py-0.5 text-xs"
                data-testid={`feature-repick-face-${index}`}
                onClick={() => onRepickFace(feature)}
              >
                {REPICK_FACE_ACTION}
              </Button>
            </div>
          ) : null}
        </li>
      ) : null}
      {asked(moved) && moved !== null && onRepickEdges !== undefined ? (
        <li className="py-1 pl-[38px] pr-3">
          <MovedEdgeNotice
            warning={moved}
            onRepick={() => onRepickEdges(feature)}
            {...(onDismissWarning !== undefined
              ? { onDismiss: () => onDismissWarning(moved.key) }
              : {})}
            data-testid={`feature-resolution-${index}`}
            repickTestId={`feature-repick-edges-${index}`}
            dismissTestId={`feature-resolution-dismiss-${index}`}
          />
        </li>
      ) : null}
      {asked(lost) && lost !== null ? (
        <li className="py-1 pl-[38px] pr-3">
          <Notice
            role="status"
            label={lost.label}
            layout="stacked"
            data-testid={`feature-projection-${index}`}
            {...(onDismissWarning !== undefined
              ? {
                  onDismiss: () => onDismissWarning(lost.key),
                  dismissTestId: `feature-projection-dismiss-${index}`,
                }
              : {})}
          >
            {lost.sentence}
          </Notice>
        </li>
      ) : null}
      {suspect === undefined ? null : (
        <QuietNote testId={`feature-suspect-${index}`}>
          {`It may be because ${suspect.name} failed. Fix that one first.`}
        </QuietNote>
      )}
      {dependents === null ? null : (
        <QuietNote testId="feature-dependents-note">{dependents}</QuietNote>
      )}
    </>
  );
}

function QuietNote({
  testId,
  children,
}: {
  testId: string;
  children: ReactNode;
}) {
  return (
    <li
      className="pb-1 pl-[50px] pr-3 font-body text-xs text-gauge"
      data-testid={testId}
    >
      {children}
    </li>
  );
}
