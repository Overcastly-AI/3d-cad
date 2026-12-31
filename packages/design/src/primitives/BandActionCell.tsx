/**
 * One action of a full-width band: its word, then the key or the reason, on
 * one line. `accent` marks the one commit in a run.
 *
 * Gated, it is `aria-disabled` and not `disabled`, so it still hovers and
 * focuses and the caption can say why. Only the word dims: the reason has to
 * stay readable. Playwright's `toBeDisabled()` honors `aria-disabled`.
 */
import type { ButtonHTMLAttributes, MouseEvent, ReactNode } from "react";

import { cx } from "../cx";

export interface BandActionCellProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** The action, e.g. "OK", "To tip". */
  label: string;
  /** Quiet, after it: the accelerator, or WHY the cell is gated. */
  caption?: ReactNode;
  /** The primary commit of the run — carries the brass accent. */
  accent?: boolean;
}

export function BandActionCell({
  label,
  caption,
  accent = false,
  className,
  type,
  disabled,
  onClick,
  ...rest
}: BandActionCellProps) {
  const isDisabled = disabled === true;
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (isDisabled) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  return (
    <button
      type={type ?? "button"}
      aria-disabled={isDisabled || undefined}
      onClick={handleClick}
      className={cx(
        "flex min-h-target items-center justify-center gap-2 whitespace-nowrap px-3",
        "motion-safe:transition-colors motion-safe:duration-fast",
        "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass",
        isDisabled
          ? "cursor-not-allowed"
          : accent
            ? "text-brass hover:bg-brass/10"
            : "text-mist hover:bg-hairline/40",
        className,
      )}
      {...rest}
    >
      <span className={cx("font-body text-sm", isDisabled && "text-etch")}>
        {label}
      </span>
      {caption !== undefined ? (
        <span className="font-body text-xs text-gauge">{caption}</span>
      ) : null}
    </button>
  );
}
