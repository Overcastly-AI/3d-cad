/**
 * A dimension's own line, broken where its value sits.
 *
 * The value used to sit on a paper patch, which also blanked whatever part
 * outline ran under it. Drafting practice is the other way round: the dimension
 * line breaks for the figure and the object line never does. The break is a dash
 * pattern, so the line keeps its true ends. The SVG/PDF serializers do the same
 * (`geometry/drawings/text_break.py`).
 */
import { drawing } from "@loft/design";

import type { ComposedMeasuredDimension } from "../api/drawings";

type StampText = Pick<ComposedMeasuredDimension["text"], "value" | "runs">;

/** The box (mm) a value stamp needs, along and across its own text
 * direction: half a millimetre clear above and below, so a value seated over its
 * dimension line leaves that line whole. */
export function valueStampBox(text: StampText): { w: number; h: number } {
  // Stacked text (deviations, limits) is as large as its outermost pieces.
  if (text.runs !== undefined && text.runs.length > 0) {
    const reach = (at: number, half: number) => 2 * (Math.abs(at) + half);
    return {
      w:
        Math.max(
          ...text.runs.map((r) =>
            reach(r.dx, (r.text.length * r.size_mm * 0.62) / 2),
          ),
        ) + 1.8,
      h: Math.max(...text.runs.map((r) => reach(r.dy, r.size_mm / 2))) + 1.0,
    };
  }
  return {
    w: text.value.length * drawing.dimensionTextMm * 0.62 + 1.8,
    h: drawing.dimensionTextMm + 1.0,
  };
}

/** The `stroke-dasharray` that leaves the value's box clear of `line`, or
 * undefined when the line does not cross it. */
export function valueBreak(
  line: { x1: number; y1: number; x2: number; y2: number },
  text: ComposedMeasuredDimension["text"],
): string | undefined {
  const { w, h } = valueStampBox(text);
  const angle = (text.angle * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // The line in the text's own frame: u along the text, v across it.
  const local = (x: number, y: number) => ({
    u: (x - text.x) * cos + (y - text.y) * sin,
    v: -(x - text.x) * sin + (y - text.y) * cos,
  });
  const a = local(line.x1, line.y1);
  const b = local(line.x2, line.y2);
  let t0 = 0;
  let t1 = 1;
  for (const [from, to, half] of [
    [a.u, b.u, w / 2],
    [a.v, b.v, h / 2],
  ] as const) {
    const d = to - from;
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(from) >= half) return undefined;
      continue;
    }
    const lo = (-half - from) / d;
    const hi = (half - from) / d;
    t0 = Math.max(t0, Math.min(lo, hi));
    t1 = Math.min(t1, Math.max(lo, hi));
  }
  if (t1 - t0 < 1e-6) return undefined;
  const len = Math.hypot(line.x2 - line.x1, line.y2 - line.y1);
  const mm = (n: number) => n.toFixed(4);
  return `${mm(t0 * len)} ${mm((t1 - t0) * len)} ${mm((1 - t1) * len)} ${mm(len)}`;
}
