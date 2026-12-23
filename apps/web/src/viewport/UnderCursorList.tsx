/**
 * THE SECTION AT THE CURSOR, drawn — one list of everything a ray through the
 * cursor crosses, nearest first, shared by the mate pick's docked strip
 * (MATE-1, `MateColumnStrip`) and the part workspace's Select Other
 * (`SelectOtherMenu`). Extracted on the second use, so both read alike.
 *
 * A section line: one hairline runs down the gutter (the ray) and each row
 * hangs a tick off it, heavy and brass for the row being aimed at. Every row
 * is a real `<button>`: hovering or focusing it aims at that entity (the
 * viewport pre-highlights it), clicking it takes it.
 */
import { cx } from "@loft/design";
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";

export interface UnderCursorRow {
  /** Stable React key. */
  key: string;
  /** What the modeller reads first ("Bracket 1", "Edge 12 · Line 76 mm"). */
  label: ReactNode;
  /** The tie-breaker, right-aligned ("30, 20, 6"). */
  detail: ReactNode;
  /** The row's accessible name. */
  ariaLabel: string;
  /** Test id and data attributes the specs drive the row by. */
  rowProps?: Record<`data-${string}`, string | number | undefined>;
}

export interface UnderCursorListProps {
  rows: readonly UnderCursorRow[];
  /** Which row is aimed at. */
  depth: number;
  title: string;
  ariaLabel: string;
  onAim: (index: number) => void;
  onPick: (index: number) => void;
  /** The pointer or focus left the list. */
  onLeave: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  className?: string;
  style?: CSSProperties;
  "data-testid"?: string;
  /** Extra attributes on the frame (`data-depth`, `data-count`, ...). */
  frameProps?: Record<`data-${string}`, string | number | undefined>;
}

export function UnderCursorList({
  rows,
  depth,
  title,
  ariaLabel,
  onAim,
  onPick,
  onLeave,
  onKeyDown,
  className,
  style,
  "data-testid": testId,
  frameProps,
}: UnderCursorListProps) {
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      onAim(Math.min(rows.length - 1, depth + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      onAim(Math.max(0, depth - 1));
    }
    onKeyDown?.(event);
  };
  return (
    <div
      data-testid={testId}
      {...frameProps}
      role="group"
      aria-label={ariaLabel}
      onKeyDown={keys}
      onMouseLeave={onLeave}
      onBlur={onLeave}
      style={style}
      className={cx(
        "border border-hairline bg-anvil/95 px-2.5 py-2 shadow-float backdrop-blur-sm",
        className,
      )}
    >
      <div className="flex items-baseline justify-between">
        <span className="font-display text-2xs uppercase tracking-[0.18em] text-brass">
          {title}
        </span>
        <span className="font-display text-2xs tabular-nums text-gauge">
          {depth + 1}/{rows.length}
        </span>
      </div>
      <div className="relative mt-1.5 pl-3 before:absolute before:bottom-1.5 before:left-[3px] before:top-1.5 before:w-px before:bg-etch before:content-['']">
        {rows.map((row, index) => {
          const on = index === depth;
          return (
            <button
              key={row.key}
              type="button"
              {...row.rowProps}
              data-active={on ? "true" : "false"}
              aria-pressed={on}
              aria-label={row.ariaLabel}
              onMouseEnter={() => onAim(index)}
              onFocus={() => onAim(index)}
              onClick={() => onPick(index)}
              className={cx(
                "group/mc relative flex min-h-target-dense w-full items-baseline justify-between gap-2 py-0.5 text-left outline-none",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brass",
              )}
            >
              <span
                aria-hidden
                className={cx(
                  "absolute -left-3 top-1/2 -translate-y-1/2 transition-colors duration-fast",
                  on ? "h-0.5 w-2.5 bg-brass" : "h-px w-2 bg-etch",
                  "group-hover/mc:bg-brass-hover",
                )}
              />
              <span
                className={cx(
                  "truncate font-body text-xs transition-colors duration-fast",
                  on
                    ? "text-brass"
                    : "text-mist group-hover/mc:text-brass-hover",
                )}
              >
                {row.label}
              </span>
              <span
                className={cx(
                  "shrink-0 font-display text-2xs tabular-nums transition-colors duration-fast",
                  on ? "text-brass" : "text-gauge",
                )}
              >
                {row.detail}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
