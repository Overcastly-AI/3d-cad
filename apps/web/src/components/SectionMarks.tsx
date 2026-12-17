/**
 * The section marks a drawing carries: the cut-face crosshatch of a section
 * view, and the cutting line (A–A) it draws on its parent view.
 *
 * Both are drawn VERBATIM from the composed sheet (final sheet-mm SVG space),
 * with the same inks, weights and test hooks the server serializer emits, so the
 * on-screen sheet and the exported SVG/PDF/DXF read the same.
 */
import { drawing, font } from "@loft/design";

import type {
  ComposedHatch,
  ComposedSectionLine,
  ViewProjection,
} from "../api/drawings";

/**
 * A section view's crosshatch — the cut-face fill (drawings-section.md §5),
 * one angle and pitch per body. Rendered UNDER the projected edges so the cut
 * outline and any dimensions read on top of the fill. Ink + weight match the
 * server's `_HATCH_INK` / `_HATCH_W`.
 */
export function SectionHatch({ hatch }: { hatch: ComposedHatch }) {
  if (hatch.lines.length === 0) return null;
  return (
    <g
      data-testid="drawing-hatch"
      aria-hidden="true"
      stroke={drawing.hatch}
      strokeWidth={drawing.hatchWeightMm}
      // `round` matches the server serializer's hatch stroke (compose.py
      // `_emit_hatch`) so the on-screen fill == the exported SVG/PDF/DXF.
      strokeLinecap="round"
    >
      {hatch.lines.map((line, i) => (
        <line key={i} x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} />
      ))}
    </g>
  );
}

/**
 * The cutting lines of the sheet's sections, on their parent view (ISO 128-40):
 * a thin chain, thick ends, arrows in the direction of sight and the section
 * letter at each arrow — mirrors `svg.py` `_emit_section_lines`.
 */
export function SectionLines({
  lines,
  projection,
}: {
  lines: readonly ComposedSectionLine[];
  projection: ViewProjection;
}) {
  if (lines.length === 0) return null;
  return (
    <>
      {lines.map((line, i) => (
        <g
          key={i}
          data-testid="drawing-section-line"
          data-view={projection}
          data-label={line.label}
          stroke={drawing.edgeVisible}
          strokeLinecap="butt"
        >
          {(
            [
              [line.chain, drawing.centreMarkWeightMm],
              [line.shafts, drawing.dimensionWeightMm],
              [line.thick, drawing.sectionThickWeightMm],
            ] as const
          ).map(([strokes, width], j) =>
            strokes.map((st, k) => (
              <line
                key={`${j}-${k}`}
                x1={st.x1}
                y1={st.y1}
                x2={st.x2}
                y2={st.y2}
                strokeWidth={width}
              />
            )),
          )}
          {line.arrows.map((arrow, j) => (
            <polygon
              key={`a${j}`}
              points={arrow.map((p) => `${p.x},${p.y}`).join(" ")}
              fill={drawing.edgeVisible}
              stroke="none"
            />
          ))}
          {line.letters.map((at, j) => (
            <text
              key={`t${j}`}
              data-testid="drawing-section-letter"
              x={at.x}
              y={at.y}
              textAnchor="middle"
              dominantBaseline="central"
              fill={drawing.dimensionText}
              stroke="none"
              fontFamily={font.data}
              fontSize={drawing.sectionLetterMm}
            >
              {line.label}
            </text>
          ))}
        </g>
      ))}
    </>
  );
}
