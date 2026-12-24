/** A placed dimension as the composer drew it: lines, arrowheads and its value. */
import { drawing, font } from "@loft/design";

import type { ComposedDimension, DimensionParams } from "../api/drawings";
import { valueBreak, valueStampBox } from "../drawing/textBreak";

/** The three vertices of a composed arrowhead as an SVG `points` string. */
export function arrowPoints(arrow: {
  points: readonly { x_mm: number; y_mm: number }[];
}): string {
  return arrow.points.map((p) => `${p.x_mm},${p.y_mm}`).join(" ");
}

/** A placed dimension — extension + dimension lines, arrowheads, value stamp.
 * Drawn VERBATIM from the composed model (coordinates are final SVG space). */
export function DimensionGlyph({ dim }: { dim: ComposedDimension }) {
  const dimensionType: DimensionParams["type"] = dim.dimension_type;
  const dimensionId = dim.dimension_id ?? undefined;
  if (dim.kind === "error") {
    const { at, code } = dim;
    // The words are the server's ("DIAMETER DIM: REFERENCE LOST - RE-PICK THE
    // EDGE"): there is deliberately no second phrase table on this side.
    const caption = dim.message === "" ? null : dim.message;
    return (
      <g
        data-testid="drawing-dimension"
        data-dimension-id={dimensionId}
        data-dimension-type={dimensionType}
        data-dimension-error={code}
        // The app's words about a broken reference are for the person editing
        // the sheet. They never print (DRAW-ERROR-PRINTS): the export strips
        // this node and warns about the dimension instead.
        data-placement-chrome="dimension-error"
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
  const runs = text.runs ?? [];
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
      {lines.map((l, i) => {
        // Broken for the value, so the part's outline never has to be. The frame
        // of a basic dimension stands round the value and is drawn whole.
        const gap = l.role === "box" ? undefined : valueBreak(l, text);
        return (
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
            strokeLinecap={gap === undefined ? "round" : "butt"}
            strokeDasharray={gap}
          />
        );
      })}
      {arrows.map((arrow, i) => (
        <polygon
          key={i}
          points={arrowPoints(arrow)}
          fill={drawing.dimensionInk}
        />
      ))}
      <g transform={`rotate(${text.angle} ${text.x} ${text.y})`}>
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
    </g>
  );
}

/** Paper behind each value, over a section's hatching and under its outlines:
 * hatching is interrupted for a figure, an object line never is. */
export function HatchClearings({
  dims,
}: {
  dims: readonly ComposedDimension[];
}) {
  return dims.map((dim, i) => {
    if (dim.kind === "error") return null;
    const { w, h } = valueStampBox(dim.text);
    return (
      <rect
        key={dim.dimension_id ?? i}
        data-testid="drawing-hatch-clearing"
        x={dim.text.x - w / 2}
        y={dim.text.y - h / 2}
        width={w}
        height={h}
        transform={`rotate(${dim.text.angle} ${dim.text.x} ${dim.text.y})`}
        fill={drawing.paper}
        pointerEvents="none"
      />
    );
  });
}
