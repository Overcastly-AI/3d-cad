/**
 * What failed, pinned above the browser: it never scrolls away, folds away or
 * gets dismissed. It leaves when every feature builds again. While a rebuild
 * is running the last answer stays, because the panel must not jump and
 * nothing has said the part is fixed.
 */
import { useState } from "react";

import {
  failureSentence,
  type BuildFeatureRef,
  type PartBuild,
} from "../../features/partBuild";
import { PinnedFailure } from "./PinnedFailure";

/** The failure to show: the build's own, or the last one while it rebuilds. */
export function useHeldFailure(
  build: PartBuild,
  partId: string | null,
): PartBuild | null {
  const [held, setHeld] = useState<{
    partId: string | null;
    build: PartBuild;
  } | null>(null);
  const settled = build.solve === "failed" || build.solve === "solved";
  const next = build.failed
    ? held?.build === build && held.partId === partId
      ? held
      : { partId, build }
    : settled || held?.partId !== partId
      ? null
      : held;
  if (next !== held) setHeld(next);
  return next?.build ?? null;
}

export function BuildFailure({
  build,
  compact,
  onGoTo,
}: {
  build: PartBuild;
  /** An editor is open above: one line, so the editor keeps its room. */
  compact: boolean;
  onGoTo: (failure: BuildFeatureRef) => void;
}) {
  const { failure } = build;
  return (
    <PinnedFailure
      headline={
        failure === null ? "A feature failed." : `${failure.name} failed.`
      }
      detail={failureSentence(build)}
      compact={compact}
      goTo={
        failure === null
          ? null
          : { name: failure.name, run: () => onGoTo(failure) }
      }
      testId="partial-body-notice"
      goToTestId="partial-body-show-failure"
    />
  );
}
