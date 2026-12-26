/**
 * What failed, pinned above the browser: it never scrolls away, folds away or
 * gets dismissed. It leaves when every feature builds again. While a rebuild
 * is running the last answer stays, because the panel must not jump and
 * nothing has said the part is fixed.
 */
import { cx } from "@loft/design";
import { useState } from "react";

import {
  failureSentence,
  type BuildFeatureRef,
  type PartBuild,
} from "../../features/partBuild";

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
    <div
      role="status"
      data-testid="partial-body-notice"
      className={cx(
        "border-t border-hairline px-2.5 font-body text-xs text-mist shadow-[inset_3px_0_0_theme(colors.flag)]",
        compact ? "flex items-baseline gap-2 py-1" : "py-2",
      )}
    >
      <p className={compact ? "min-w-0 grow truncate" : undefined}>
        <b className="font-semibold text-flag">
          {failure === null ? "A feature failed." : `${failure.name} failed.`}
        </b>
        <span className={compact ? "sr-only" : undefined}>
          {` ${failureSentence(build)}`}
        </span>
      </p>
      {failure === null ? null : (
        <button
          type="button"
          onClick={() => onGoTo(failure)}
          data-testid="partial-body-show-failure"
          aria-label={`Go to ${failure.name}`}
          className={cx(
            "max-w-full shrink-0 truncate text-left font-medium text-brass hover:text-brass-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass",
            !compact && "mt-1 block min-h-target-dense",
          )}
        >
          {compact ? "Go to it" : `Go to ${failure.name}`}
        </button>
      )}
    </div>
  );
}
