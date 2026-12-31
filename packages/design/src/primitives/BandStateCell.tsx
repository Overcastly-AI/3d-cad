/**
 * One STATE of a full-width band: the open command, or the feature a pattern
 * will repeat, in brass. `BandActionCell` is what you can do; this is where you
 * are. It is no tool, so the band never sheds or folds it away: render nothing
 * when there is nothing to say.
 *
 * Where the state can be left from here, give it `onClear`: a state with no
 * way out is a dead end.
 */
import type { HTMLAttributes, ReactNode } from "react";

import { cx } from "../cx";
import { CloseIcon } from "./icons";

export interface BandStateCellProps extends HTMLAttributes<HTMLDivElement> {
  /** What kind of state this is ("Scope"), where the value does not say. */
  eyebrow?: string;
  /** The state's own name — the feature, the command. Carries the brass. */
  value: ReactNode;
  /** QA hook on the value node (the text a spec reads). */
  valueTestId?: string;
  /** Retire this state. Omit where the state cannot be retired from here. */
  onClear?: () => void;
  /** The accessible name of the retraction — say what leaves, not "close". */
  clearLabel?: string;
  clearTestId?: string;
}

export function BandStateCell({
  eyebrow,
  value,
  valueTestId,
  onClear,
  clearLabel,
  clearTestId,
  className,
  ...rest
}: BandStateCellProps) {
  return (
    <div
      className={cx("flex min-w-0 items-center gap-1 px-3", className)}
      {...rest}
    >
      <div className="flex min-w-0 items-center gap-1.5 whitespace-nowrap font-body text-sm">
        {eyebrow === undefined ? null : (
          <span className="shrink-0 text-gauge">{eyebrow}</span>
        )}
        <span
          data-testid={valueTestId}
          className="min-w-0 truncate text-brass"
          // A long name is cut to the room there is; the whole of it is here.
          title={typeof value === "string" ? value : undefined}
        >
          {value}
        </span>
      </div>
      {onClear !== undefined ? (
        <button
          type="button"
          aria-label={clearLabel}
          data-testid={clearTestId}
          onClick={onClear}
          className={cx(
            "flex size-6 shrink-0 items-center justify-center rounded-sm text-gauge",
            "hover:bg-carbide hover:text-mist",
            "motion-safe:transition-colors motion-safe:duration-fast",
            "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass",
          )}
        >
          <CloseIcon size={12} />
        </button>
      ) : null}
    </div>
  );
}
