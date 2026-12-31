import type { HTMLAttributes } from "react";

import { cx } from "../cx";

/**
 * The one row above the model. Above the panels (`z-band`), because tooltips
 * and menus hang from it into the view; and it clips sideways only, so nothing
 * in it can ever widen the page.
 */
export function Toolbar({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <header
      className={cx(
        "relative z-band flex h-toolbar shrink-0 items-center gap-1.5 overflow-x-clip border-b border-hairline bg-anvil px-2",
        className,
      )}
      {...rest}
    />
  );
}

/** Status chip — tracked caps, brass on dark, drawing-stamp rectangular. */
export function Chip({ className, ...rest }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-sm border border-hairline bg-carbide px-2 py-0.5",
        "font-display text-2xs uppercase tracking-[0.18em] text-brass",
        className,
      )}
      {...rest}
    />
  );
}
