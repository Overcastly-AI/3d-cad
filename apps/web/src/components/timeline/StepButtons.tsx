import { cx } from "@loft/design";

const GLYPHS = {
  start: "M4 3.5v9M12.5 4v8L6.5 8z",
  back: "M11 4v8L5 8z",
  forward: "M5 4v8l6-4z",
  end: "M12 3.5v9M3.5 4v8l6-4z",
};

/**
 * Roll back and forward a step at a time, or to either end. A button that
 * cannot move the stop keeps its place and says why.
 */
export function StepButtons({
  slot,
  count,
  gate,
  onTravel,
}: {
  slot: number;
  count: number;
  /** Why the stop is held just now. */
  gate: string | undefined;
  onTravel: (slot: number) => void;
}) {
  const atStart = slot <= 0 ? "Only the first step is built" : undefined;
  const atEnd = slot >= count - 1 ? "Everything is built" : undefined;
  const buttons = [
    ["start", "timeline-to-start", "Back to the first step", "Shift+[", 0],
    ["back", "timeline-back", "One step back", "[", slot - 1],
    ["forward", "timeline-forward", "One step forward", "]", slot + 1],
    ["end", "timeline-to-tip", "Forward to the end", "Shift+]", count - 1],
  ] as const;
  return (
    <div
      role="group"
      aria-label="Roll back and forward"
      className="flex shrink-0 items-stretch border-r border-hairline px-1"
    >
      {buttons.map(([glyph, testId, label, key, to]) => {
        const why =
          count === 0
            ? "No steps yet"
            : (gate ??
              (glyph === "start" || glyph === "back" ? atStart : atEnd));
        return (
          <button
            key={glyph}
            type="button"
            data-testid={testId}
            aria-label={label}
            aria-disabled={why !== undefined || undefined}
            title={why ?? `${label} (${key})`}
            onClick={() => {
              if (why === undefined) onTravel(to);
            }}
            className={cx(
              "flex w-[26px] items-center justify-center [@media(pointer:coarse)]:w-10",
              "motion-safe:transition-colors motion-safe:duration-fast",
              "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass",
              why === undefined
                ? "text-mist hover:bg-carbide"
                : "cursor-not-allowed text-etch",
            )}
          >
            <svg
              aria-hidden
              width={16}
              height={16}
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.25}
              strokeLinejoin="round"
            >
              <path d={GLYPHS[glyph]} />
            </svg>
          </button>
        );
      })}
    </div>
  );
}
