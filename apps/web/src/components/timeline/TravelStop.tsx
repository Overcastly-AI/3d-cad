import { cx, layout } from "@loft/design";
import type { ComponentPropsWithRef } from "react";

const HEIGHT = layout.timelineHeight;

/**
 * The roll-back stop: a brass blade across the strip with a grip on it. Brass is
 * its alone here. A held stop drops its grab cursor and hover, so it does not
 * invite a drag it would ignore.
 */
export function TravelStop({
  held,
  ...rest
}: { held: boolean } & ComponentPropsWithRef<"button">) {
  return (
    <button
      type="button"
      role="slider"
      aria-label="Travel stop"
      aria-orientation="horizontal"
      aria-disabled={held || undefined}
      data-testid="timeline-stop"
      className={cx(
        "absolute inset-y-0 left-1/2 z-10 w-6 -translate-x-1/2 touch-none text-brass",
        "motion-safe:transition-colors motion-safe:duration-fast",
        held
          ? "cursor-progress opacity-60"
          : "cursor-ew-resize hover:text-brass-hover",
        // Mist, inside the blade: a brass ring on brass is not visible, and an
        // outer one is clipped by the scroll box.
        "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-mist",
      )}
      {...rest}
    >
      <svg
        aria-hidden
        focusable="false"
        width={24}
        height={HEIGHT}
        viewBox={`0 0 24 ${HEIGHT}`}
        className="pointer-events-none absolute inset-0"
      >
        <rect
          x={11}
          y={0}
          width={2}
          height={HEIGHT / 2 - 8}
          fill="currentColor"
        />
        <rect
          x={11}
          y={HEIGHT / 2 + 8}
          width={2}
          height={HEIGHT / 2 - 8}
          fill="currentColor"
        />
        <rect
          x={6}
          y={HEIGHT / 2 - 8}
          width={12}
          height={16}
          rx={1}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
        />
      </svg>
    </button>
  );
}
