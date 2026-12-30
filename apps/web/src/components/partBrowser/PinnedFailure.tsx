/** What failed, pinned above a browser, and the way to its row. */
import { cx } from "@loft/design";

export function PinnedFailure({
  headline,
  detail,
  compact = false,
  goTo,
  testId,
  goToTestId,
}: {
  headline: string;
  detail: string;
  /** One line, for a panel that shares its column. */
  compact?: boolean;
  goTo: { name: string; run: () => void } | null;
  testId: string;
  goToTestId: string;
}) {
  return (
    <div
      role="status"
      data-testid={testId}
      className={cx(
        "border-t border-hairline px-2.5 font-body text-xs text-mist shadow-[inset_3px_0_0_theme(colors.flag)]",
        compact ? "flex items-baseline gap-2 py-1" : "py-2",
      )}
    >
      <p className={compact ? "min-w-0 grow truncate" : undefined}>
        <b className="font-semibold text-flag">{headline}</b>
        <span className={compact ? "sr-only" : undefined}>{` ${detail}`}</span>
      </p>
      {goTo === null ? null : (
        <button
          type="button"
          onClick={goTo.run}
          data-testid={goToTestId}
          aria-label={`Go to ${goTo.name}`}
          className={cx(
            "max-w-full shrink-0 truncate text-left font-medium text-brass hover:text-brass-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass",
            !compact && "mt-1 block min-h-target-dense",
          )}
        >
          {compact ? "Go to it" : `Go to ${goTo.name}`}
        </button>
      )}
    </div>
  );
}
