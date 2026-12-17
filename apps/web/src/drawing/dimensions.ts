/**
 * Drawing-dimension client helpers — the sliver left after the DE-1c placement
 * cutover. Dimension PLACEMENT (extension/witness lines, arrowheads, angular arc
 * sweep, text position/angle, the sibling-collision flip) moved server-side into
 * the composed sheet (`geometry.drawings.compose`), which stamps the final value
 * string too (`ComposedDimText.value`). What remains is what the CLIENT still
 * needs, neither of it placement:
 *
 *  - `edgeSignatureKey`: a rounding-stable key for a model edge, used to build
 *    the sheet's per-edge / per-vertex React + selection keys, and
 *  - `formatDimensionLabel`: the value formatter the Dimensions side-PANEL uses
 *    to echo a measured dimension in its list (the SHEET reads the server-stamped
 *    `ComposedDimText.value`; the panel measures off the evaluate result).
 */
import type { DimensionParams, EdgeSignature } from "../api/drawings";

// --- signature key (a model edge → a stable, rounding-independent key) ----
/** Round a coordinate so the stored signature matches the re-projected one. */
const r3 = (n: number): string => n.toFixed(3);

/** A rounded, orientation-independent key for a model-edge signature. */
export function edgeSignatureKey(sig: EdgeSignature): string {
  const pt = (p: { x: number; y: number; z: number }): string =>
    `${r3(p.x)},${r3(p.y)},${r3(p.z)}`;
  return `${sig.curve}|${pt(sig.end_a)}|${pt(sig.end_b)}|${pt(sig.midpoint)}`;
}

// --- value formatting (the Dimensions side-panel) ------------------------
/**
 * A dimension's number as the sheet stamps it — mirrors the server's
 * `dimension_number_text`. No precision is the drafting default (ISO 129-1):
 * 2 places (1 for an angle) with trailing zeros dropped, so the plate reads
 * `100` and the hole `6.6`. An explicit precision keeps its zeros.
 */
export function dimensionNumberText(
  value: number,
  unit: string | null | undefined,
  precision?: number | null,
): string {
  const places = precision ?? (unit === "deg" ? 1 : 2);
  let text = value.toFixed(places);
  if ((precision === null || precision === undefined) && text.includes(".")) {
    text = text.replace(/0+$/, "").replace(/\.$/, "");
  }
  return text === "-0" ? "0" : text;
}

/** A measured hole as the server reports it (`MeasuredDimension.hole`). */
export interface HoleCalloutValue {
  count: number;
  diameter_mm: number;
  thru: boolean;
  depth_mm?: number | null;
}

/** `4X Ø9 THRU` / `Ø6.6 x 5 DEEP` — mirrors the server's `format_hole_callout`. */
export function formatHoleCallout(
  hole: HoleCalloutValue,
  precision?: number | null,
): string {
  const count = hole.count > 1 ? `${hole.count}X ` : "";
  const dia = dimensionNumberText(hole.diameter_mm, "mm", precision);
  if (hole.thru || hole.depth_mm === null || hole.depth_mm === undefined) {
    return `${count}Ø${dia} THRU`;
  }
  const depth = dimensionNumberText(hole.depth_mm, "mm", precision);
  return `${count}Ø${dia} x ${depth} DEEP`;
}

/**
 * The stamped label with its drafting prefix/suffix: `Ø10` (diameter), `R5`
 * (radius), `90°` (angular), `40` (linear). Mirrors the server's
 * `format_dimension_label` so the panel and the composed sheet read the same.
 */
export function formatDimensionLabel(
  type: DimensionParams["type"],
  value: number,
  unit: string | null | undefined,
  precision?: number | null,
): string {
  const n = dimensionNumberText(value, unit, precision);
  switch (type) {
    case "diameter":
    case "hole_callout":
      return `Ø${n}`;
    case "radius":
      return `R${n}`;
    case "angular":
      return `${n}°`;
    default:
      return n;
  }
}
