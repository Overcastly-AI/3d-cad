/** What the drawing sheet shows in place of a view that could not be drawn. */
import { drawing, font } from "@loft/design";

import type {
  ComposedPoint,
  FeatureError,
  ViewProjection,
} from "../api/drawings";

/** Wrap `text` into lines of at most `maxChars`, at word boundaries (SVG `<text>`
 * does not wrap). Caps at `maxLines`, ellipsizing the overflow. */
function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
    if (lines.length === maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines) {
    const last = lines[maxLines - 1] ?? "";
    if (last.length > maxChars)
      lines[maxLines - 1] = `${last.slice(0, maxChars - 1)}…`;
  }
  return lines;
}

/** A friendly headline per typed view error (sheet-metal.md §7 / drawings §1.5). */
function errorHeadline(
  projection: ViewProjection,
  code: string | undefined,
): string {
  if (code === "flat_pattern_not_sheet_metal") return "NOT A SHEET-METAL PART";
  if (code === "subshape_unresolved") return "BEND UNRESOLVED";
  if (code === "section_plane_not_principal") return "PLANE NOT AXIS-ALIGNED";
  if (code === "section_plane_misses_body") return "PLANE MISSES THE PART";
  if (code === "section_empty") return "NO CUT FACE";
  if (code === "section_params_missing") return "NO CUTTING PLANE SET";
  if (projection === "section") return "SECTION FAILED";
  return projection === "flat_pattern" ? "FLAT PATTERN FAILED" : "VIEW FAILED";
}

/** Forward-looking guidance for a typed section failure (drawings-section.md §7) —
 * an error explains what went wrong and how to fix it (frontend-design). */
function sectionDetail(code: string | undefined): string | null {
  if (code === "section_plane_not_principal")
    return "v1 cuts on an axis-aligned plane. Choose XY, XZ, YZ, or an offset datum parallel to one.";
  if (code === "section_plane_misses_body")
    return "The cutting plane doesn't pass through the part. Choose a plane that intersects it.";
  if (code === "section_empty")
    return "The plane grazes the part without cutting a face. Move it into the solid.";
  if (code === "section_params_missing")
    return "This section view has no cutting plane. Re-create it and pick a plane.";
  return null;
}

/** An honest inline error state for a view that produced no geometry — a dashed
 * placeholder box carrying the typed reason (never a crash or a silent blank).
 * The flat-pattern "not sheet metal" case reads as guidance, not a failure mood
 * (frontend-design: an error explains what went wrong and points forward). */
export function FailedView({
  projection,
  anchor,
  error,
}: {
  projection: ViewProjection;
  anchor: ComposedPoint;
  error: FeatureError | null;
}) {
  const headline = errorHeadline(projection, error?.code);
  const detail =
    error?.code === "flat_pattern_not_sheet_metal"
      ? "Add a base flange and an edge flange to unfold a flat blank."
      : (sectionDetail(error?.code) ??
        error?.message ??
        "This view produced no geometry.");
  const lines = wrapText(detail, 34, 3);
  const boxW = 78;
  const boxH = 20 + lines.length * 4.4;
  return (
    <g
      data-testid="drawing-view-error"
      // On-screen guidance, not drafting content: never exported.
      data-placement-chrome="view-error"
      data-error-code={error?.code ?? "unknown"}
    >
      <rect
        x={anchor.x_mm - boxW / 2}
        y={anchor.y_mm - boxH / 2}
        width={boxW}
        height={boxH}
        fill="none"
        stroke={drawing.edgeHidden}
        strokeWidth={drawing.hiddenWeightMm}
        strokeDasharray={`${drawing.hiddenDashMm} ${drawing.hiddenGapMm}`}
      />
      <text
        x={anchor.x_mm}
        y={anchor.y_mm - boxH / 2 + 8}
        textAnchor="middle"
        fill={drawing.dimensionFlag}
        fontFamily={font.display}
        fontSize={3.4}
        letterSpacing={0.6}
      >
        {headline}
      </text>
      {lines.map((line, i) => (
        <text
          key={i}
          x={anchor.x_mm}
          y={anchor.y_mm - boxH / 2 + 14 + i * 4.4}
          textAnchor="middle"
          fill={drawing.label}
          fontFamily={font.data}
          fontSize={2.8}
        >
          {line}
        </text>
      ))}
    </g>
  );
}
