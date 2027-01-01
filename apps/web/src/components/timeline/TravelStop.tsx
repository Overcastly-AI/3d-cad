import { cx } from "@loft/design";
import type { ComponentPropsWithRef } from "react";

/**
 * The roll-back stop: a brass block that says how far the part is built. At the
 * end it is only an outline, since nothing is held back. A held stop drops its
 * grab cursor and hover, so it does not invite a drag it would ignore.
 */
export function TravelStop({
  held,
  at,
  count,
  className,
  ...rest
}: {
  held: boolean;
  /** The last step that is built, -1 before the first. */
  at: number;
  count: number;
} & ComponentPropsWithRef<"button">) {
  const atEnd = at >= count - 1;
  return (
    <button
      type="button"
      role="slider"
      aria-label="Travel stop"
      aria-orientation="horizontal"
      aria-disabled={held || undefined}
      data-testid="timeline-stop"
      className={cx(
        "relative z-10 mx-1 flex h-full min-w-[3.25rem] shrink-0 items-center justify-center rounded-sm border border-brass px-2",
        "touch-none whitespace-nowrap font-data text-xs leading-none tabular-nums",
        "motion-safe:transition-colors motion-safe:duration-fast",
        atEnd ? "bg-anvil text-brass" : "bg-brass text-carbide",
        held
          ? "cursor-progress opacity-60"
          : cx(
              "cursor-ew-resize",
              atEnd ? "hover:bg-carbide" : "hover:bg-brass-hover",
            ),
        "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2",
        atEnd ? "focus-visible:outline-brass" : "focus-visible:outline-carbide",
        className,
      )}
      {...rest}
    >
      <span data-testid="timeline-position">
        {atEnd
          ? `${count} step${count === 1 ? "" : "s"}`
          : `${at + 1} of ${count}`}
      </span>
    </button>
  );
}
