/** A placed dimension as the composer drew it: lines, arrowheads and its value. */
import { drawing, font } from "@loft/design";

import type {
  ComposedDimension,
  ComposedMeasuredDimension,
  DimensionParams,
} from "../api/drawings";

/** The three vertices of a composed arrowhead as an SVG `points` string. */
export function arrowPoints(arrow: {
  points: readonly { x_mm: number; y_mm: number }[];
}): string {
  return arrow.points.map((p) => `${p.x_mm},${p.y_mm}`).join(" ");
}

/** Value-stamp halo size (mm) for `text` — the seat the stamp paints on. */
export function valueStampBox(text: ComposedMeasuredDimension["text"]): {
  w: number;
  h: number;
} {
  // Stacked text (deviations, limits) is as large as its outermost pieces.
  if (text.runs !== undefined && text.runs.length > 0) {
    const reach = (at: number, half: number) => Math.abs(at) + half;
    return {
      w:
        2 *
          Math.max(
            ...text.runs.map((r) =>
              reach(r.dx, (r.text.length * r.size_mm * 0.62) / 2),
            ),
          ) +
        1.8,
      h:
        2 * Math.max(...text.runs.map((r) => reach(r.dy, r.size_mm / 2))) + 1.4,
    };
  }
  return {
    w: text.value.length * drawing.dimensionTextMm * 0.62 + 1.8,
    h: drawing.dimensionTextMm + 1.4,
  };
}

/** A placed dimension — extension + dimension lines, arrowheads, value stamp.
 * Drawn VERBATIM from the composed model (coordinates are final SVG space). */
export function DimensionGlyph({ dim }: { dim: ComposedDimension }) {
  const dimensionType: DimensionParams["type"] = dim.dimension_type;
  const dimensionId = dim.dimension_id ?? undefined;
  if (dim.kind === "error") {
    const { at, code } = dim;
    // The WORDS the composer already carries (`message`/`text`, `7fde5d2`) —
    // "DIAMETER DIM: REFERENCE LOST - RE-PICK THE EDGE". Every exporter stamps
    // them beside the marker; this sheet drew a bare `!` and nothing else, so
    // the engineer at the screen was told less than the machinist holding the
    // PDF (QA-4b). The phrase is the SERVER's — there is deliberately no second
    // phrase table on this side of the wire.
    const caption = dim.message === "" ? null : dim.message;
    return (
      <g
        data-testid="drawing-dimension"
        data-dimension-id={dimensionId}
        data-dimension-type={dimensionType}
        data-dimension-error={code}
        // DRAFTING INK NEVER TAKES A PICK — see `DimensionGrab` for the one
        // element of a dimension that does.
        pointerEvents="none"
      >
        <title>{caption ?? `Dimension could not be measured (${code})`}</title>
        <circle
          cx={at.x_mm}
          cy={at.y_mm}
          r={2.6}
          fill="none"
          stroke={drawing.dimensionFlag}
          strokeWidth={drawing.dimensionWeightMm}
          strokeDasharray="1 1"
        />
        <text
          x={at.x_mm}
          y={at.y_mm}
          textAnchor="middle"
          dominantBaseline="central"
          fill={drawing.dimensionFlag}
          fontFamily={font.data}
          fontSize={3}
        >
          !
        </text>
        {caption !== null && dim.text ? (
          <text
            data-testid="drawing-dimension-error"
            x={dim.text.x_mm}
            y={dim.text.y_mm}
            fill={drawing.dimensionFlag}
            fontFamily={font.data}
            fontSize={drawing.dimensionErrorTextMm}
            letterSpacing={0.2}
          >
            {caption}
          </text>
        ) : null}
      </g>
    );
  }

  const { lines, arrows, text, foreshortened } = dim;
  // A paper halo behind the value so lines never cross the digits (keeps the
  // AA contrast the vellum gives — text sits on paper, not on a graphite rule).
  const { w: haloW, h: haloH } = valueStampBox(text);
  const runs = text.runs ?? [];
  const ruled = (l: (typeof lines)[number], i: number) => (
    <line
      key={i}
      // The composer's own role, exposed so a test (and anyone inspecting
      // the sheet) can tell the dimension line from its witness lines —
      // which is what "the dimension landed HERE" is measured against.
      data-dim-line-role={l.role}
      x1={l.x1}
      y1={l.y1}
      x2={l.x2}
      y2={l.y2}
      stroke={drawing.dimensionInk}
      strokeWidth={
        l.role === "extension"
          ? drawing.extensionWeightMm
          : drawing.dimensionWeightMm
      }
      strokeLinecap="round"
    />
  );
  return (
    <g
      data-testid="drawing-dimension"
      data-dimension-id={dimensionId}
      data-dimension-type={dimensionType}
      data-dimension-value={text.value}
      data-foreshortened={foreshortened ? "true" : "false"}
      // DRAFTING INK NEVER TAKES A PICK (frontend-QA 2026-08-27, P2-B). A
      // dimension's value stamp is a fat opaque blob of paint that lands
      // wherever the draughtsman put it, and with free placement that is
      // routinely in the gutter over ANOTHER view: measured with the TOP
      // view's 40 mm edge dimensioned 20 mm downward, one of the FRONT view's
      // own 40 mm pick targets became unreachable at its midpoint —
      // `elementFromPoint` returned `text[drawing-dimension-value]`. The only
      // element of a dimension that takes a pointer is now `DimensionGrab`,
      // which is deliberate, labelled, and painted UNDER the view's geometry
      // so an edge pick always wins over it.
      pointerEvents="none"
    >
      <title>
        {foreshortened
          ? `${text.value} — foreshortened; dimension in a true-size view for the drawn length`
          : text.value}
      </title>
      {lines.map((l, i) => (l.role === "box" ? null : ruled(l, i)))}
      {arrows.map((arrow, i) => (
        <polygon
          key={i}
          points={arrowPoints(arrow)}
          fill={drawing.dimensionInk}
        />
      ))}
      <g transform={`rotate(${text.angle} ${text.x} ${text.y})`}>
        <rect
          x={text.x - haloW / 2}
          y={text.y - haloH / 2}
          width={haloW}
          height={haloH}
          fill={drawing.paper}
          opacity={0.92}
        />
        {runs.map((run, i) => (
          <text
            key={i}
            x={text.x + run.dx}
            y={text.y + run.dy}
            textAnchor="middle"
            dominantBaseline="central"
            fill={foreshortened ? drawing.dimensionFlag : drawing.dimensionText}
            fontFamily={font.data}
            fontSize={run.size_mm}
          >
            {run.text}
          </text>
        ))}
        {runs.length > 0 ? null : (
          <text
            data-testid="drawing-dimension-value"
            x={text.x}
            y={text.y}
            textAnchor="middle"
            dominantBaseline="central"
            fill={foreshortened ? drawing.dimensionFlag : drawing.dimensionText}
            fontFamily={font.data}
            fontSize={drawing.dimensionTextMm}
            letterSpacing={0.1}
          >
            {text.value}
          </text>
        )}
      </g>
      {lines.map((l, i) => (l.role === "box" ? ruled(l, i) : null))}
    </g>
  );
}
