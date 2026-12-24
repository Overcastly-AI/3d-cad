/**
 * The feature tree's lines about a failed feature and what depends on it
 * (FAIL-STOPS-ALL, RESEARCH §39). As in SolidWorks and Fusion 360, a failure
 * stops only the features that need it: each of those says which feature it
 * waits for, and the failed one says how many do.
 */
import type { FeatureResult } from "../api/parts";
import type { PartBuild, WaitingFeature } from "../features/partBuild";
import { dependentsNote, waitingReason } from "../features/partBuild";

export function DependencyNotes({
  build,
  featureId,
  index,
  waiting,
  error,
}: {
  build: PartBuild;
  featureId: string;
  index: number;
  /** Set when THIS row waits for a failed feature. */
  waiting: WaitingFeature | undefined;
  /** This row's error: how it depends on that feature, or why it failed. */
  error: FeatureResult["error"] | undefined;
}) {
  if (waiting !== undefined) {
    return (
      <Note testId={`feature-waiting-${index}`} title={error?.message}>
        {waitingReason(waiting)}
      </Note>
    );
  }
  // It failed itself, on a body a failed feature is missing from.
  const suspect = build.failures.find(
    (f) => f.id === error?.upstream_feature_id && f.id !== featureId,
  );
  const note = dependentsNote(build, featureId);
  return (
    <>
      {suspect !== undefined ? (
        <Note testId={`feature-suspect-${index}`}>
          {`It may be because ${suspect.name} failed. Fix that one first.`}
        </Note>
      ) : null}
      {note !== null ? (
        <Note testId="feature-dependents-note">{note}</Note>
      ) : null}
    </>
  );
}

function Note({
  testId,
  title,
  children,
}: {
  testId: string;
  title?: string | undefined;
  children: string;
}) {
  return (
    <li className="py-1 pr-3 pl-[26px]" data-testid={testId}>
      <span className="block font-body text-xs text-gauge" title={title}>
        {children}
      </span>
    </li>
  );
}
