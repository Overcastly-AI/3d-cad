/**
 * A transient sheet hung from the command band into the viewport. Its controls
 * are its own, not the band's: `data-band-overlay` keeps them out of the
 * band's single Tab stop and its arrow keys (`CommandBand`).
 */
import { cx } from "@loft/design";
import type { ReactNode } from "react";

export function BandOverlay({
  className,
  children,
}: {
  /** Where along the band it hangs, and its own layout. */
  className: string;
  children: ReactNode;
}) {
  return (
    <div
      data-band-overlay
      className={cx("absolute top-full z-overlay mt-2", className)}
    >
      {children}
    </div>
  );
}
