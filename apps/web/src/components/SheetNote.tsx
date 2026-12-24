import { drawing, font } from "@loft/design";

import type { ComposedNote } from "../api/drawings";

/** A free-text note stamped on the sheet at its authored point (design §2.2) —
 * left-anchored graphite ink, a sibling of the title-block value stamp. Drawn
 * VERBATIM from the composed model: the anchor (`x`/`y`) is already in final
 * sheet-mm SVG space, so no transform. Mirrors the server SVG serializer exactly
 * (`data-testid="drawing-note"`, start-anchored, baseline at `y`, `noteTextMm`
 * height, 0.1 letter-spacing) so the on-screen note and the exported note read
 * identically — one placement, one palette, two renderers. */
export function SheetNote({ note }: { note: ComposedNote }) {
  return (
    <text
      data-testid="drawing-note"
      x={note.x}
      y={note.y}
      fill={drawing.dimensionText}
      fontFamily={font.data}
      fontSize={drawing.noteTextMm}
      letterSpacing={0.1}
    >
      {note.text}
    </text>
  );
}
