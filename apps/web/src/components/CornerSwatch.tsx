/**
 * The colour a corner's blend face wears in the shaded preview, beside the
 * word for it: cool where the blend fills a concave corner, warm where it cuts
 * a convex one. Decorative; the word carries the meaning.
 */
import { viewport } from "@loft/design/tokens";

import type { BlendCorner } from "../api/edgePreview";

export function CornerSwatch({ corner }: { corner: BlendCorner | undefined }) {
  return (
    <span
      aria-hidden
      className="size-2 shrink-0 border border-etch"
      style={
        corner === undefined
          ? undefined
          : { backgroundColor: viewport.blendPreview[corner] }
      }
    />
  );
}
