/** A look as a ball: its picture once drawn, its plain color until then. */
import { cx } from "@loft/design";
import { type LookKey, looks } from "@loft/design/looks";

import { useSwatches } from "../viewport/looks/swatches";

const SIZE = { row: "h-5 w-5", tile: "h-10 w-10" } as const;

export function LookSwatch({
  look,
  size,
}: {
  look: LookKey;
  size: keyof typeof SIZE;
}) {
  const url = useSwatches((state) => state.urls[look]);
  return url === undefined ? (
    <span
      aria-hidden="true"
      className={cx("block shrink-0 rounded-full", SIZE[size])}
      style={{ backgroundColor: looks[look].color }}
    />
  ) : (
    <img
      src={url}
      alt=""
      draggable={false}
      data-swatch={look}
      className={cx("block shrink-0 rounded-full", SIZE[size])}
    />
  );
}
