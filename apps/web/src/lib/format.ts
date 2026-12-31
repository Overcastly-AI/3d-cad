/** Readout formatting for the title block — unit-aware, tabular-friendly. */
import {
  fractionText,
  fromMm,
  fromMmArea,
  fromMmVolume,
  isFractions,
  isRounded,
  type LengthUnit,
  MM_PER_UNIT,
  type NumberFormat,
  significantText,
  valueFormat,
} from "@loft/design";

import type { Vec3 } from "../api/tessellate";

const integer = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/**
 * Readout precision follows the UNIT, not the number (FINDINGS burn-down
 * 2026-07-25). Two fraction digits is right in millimetres and far too coarse
 * in a coarser unit: a 100 mm³ boss reads `0.01 in³` — and a 1 mm feature reads
 * `0` in metres. So a unit that is 10^n times bigger than a millimetre earns n
 * extra digits: mm → 2 (byte-identical to before), cm → 3, in → 4, m/ft → 5.
 * One rule for every readout, so volume, area, and lengths never disagree.
 */
function fractionDigits(unit: LengthUnit): number {
  return 2 + Math.ceil(Math.log10(MM_PER_UNIT[unit]));
}

const numberFormats = new Map<number, Intl.NumberFormat>();

/**
 * A grouped value: at the decimals or digits the document sets, zeros kept, or
 * trimmed at the `unit`'s own readout precision.
 */
function formatIn(value: number, unit: LengthUnit, as?: NumberFormat): string {
  const places = valueFormat(as);
  if (typeof places === "object") return significantText(value, places, true);
  const fixed = places !== "auto";
  const digits = fixed ? places : fractionDigits(unit);
  const key = fixed ? digits : -1 - digits;
  let format = numberFormats.get(key);
  if (format === undefined) {
    format = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: fixed ? digits : 0,
      maximumFractionDigits: digits,
    });
    numberFormats.set(key, format);
  }
  const text = format.format(value);
  // What rounds to zero has no sign.
  return fixed && /^-[0.]+$/.test(text) ? text.slice(1) : text;
}

export function formatCount(value: number): string {
  return integer.format(value);
}

/**
 * Part mass-props/bbox readouts honor the document unit (FINDINGS #17): the
 * stored value is always canonical mm/mm²/mm³, so these convert at the display
 * boundary through the one units core (`@loft/design`) — the SAME seam the input
 * cells use. The cell renders the matching `{unit}³ / {unit}² / {unit}` label
 * beside the value (via the caller's `PanelRow unit=…`). The `unit` defaults to
 * `"mm"` (the identity conversion), so an mm document — and every existing mm
 * caller — reads exactly as before.
 */

/** A canonical-mm³ volume → the document unit³, thousands-grouped. */
export function formatVolume(
  mm3: number,
  unit: LengthUnit,
  places?: NumberFormat,
): string {
  return formatIn(fromMmVolume(mm3, unit), unit, places);
}

/**
 * A clash overlap volume → the document unit³ (FINDINGS burn-down 2026-07-25:
 * the clash schedule was the LAST mm-only readout on an inch page — an overlap
 * volume is a volume, and a user who set the document to inches should not have
 * to know one panel is special).
 *
 * A genuine but tiny overlap must never round to a misleading "0" on a pair the
 * panel FLAGS, so a value that would vanish at the unit's readout precision
 * (`< 10^-digits`) falls back to scientific notation instead. That floor follows
 * the unit: 0.005 mm³ reads `5.0e-3`, and the same solid in an inch document
 * (3.05e-7 in³) reads `3.1e-7` rather than `0`.
 */
export function formatOverlapVolume(
  mm3: number,
  unit: LengthUnit,
  places: NumberFormat = "auto",
): string {
  const value = fromMmVolume(mm3, unit);
  const as = valueFormat(places);
  // Significant digits never round a value away.
  if (typeof as === "object") return formatVolume(mm3, unit, as);
  const floor = 10 ** -(as === "auto" ? fractionDigits(unit) : as);
  if (value > 0 && value < floor) return value.toExponential(1);
  return formatVolume(mm3, unit, places);
}

/** A canonical-mm² area → the document unit², thousands-grouped. */
export function formatArea(
  mm2: number,
  unit: LengthUnit,
  places?: NumberFormat,
): string {
  return formatIn(fromMmArea(mm2, unit), unit, places);
}

/** A canonical-mm length in the document unit, at that unit's precision. */
export function formatLength(
  mm: number,
  unit: LengthUnit,
  places?: NumberFormat,
): string {
  return isFractions(places)
    ? fractionText(fromMm(mm, "in"), places)
    : formatIn(fromMm(mm, unit), unit, places);
}

/**
 * The exact value of lengths the document's format rounds, for a tooltip:
 * undefined when what is written is the whole of it.
 */
export function exactLengths(
  mm: readonly number[],
  unit: LengthUnit,
  as: NumberFormat,
): string | undefined {
  const values = mm.map((one) => fromMm(one, unit));
  if (!values.some((value) => isRounded(value, unit, as))) return undefined;
  const exact = values.map((value) => String(Number(value.toFixed(6)) || 0));
  return `${exact.join(", ")} ${unit}`;
}

/** {@link exactLengths} of a point. */
export const exactVec3 = (
  { x, y, z }: { x: number; y: number; z: number },
  unit: LengthUnit,
  as: NumberFormat,
): string | undefined => exactLengths([x, y, z], unit, as);

/** {@link exactLengths} of a box's size. */
export const exactExtents = (
  { min, max }: { min: Vec3; max: Vec3 },
  unit: LengthUnit,
  as: NumberFormat,
): string | undefined =>
  exactLengths([max.x - min.x, max.y - min.y, max.z - min.z], unit, as);

/** "10, 20, 30" — compact vector readout, each component in the document unit. */
export function formatVec3(
  v: Vec3,
  unit: LengthUnit = "mm",
  places?: NumberFormat,
): string {
  return [v.x, v.y, v.z].map((c) => formatLength(c, unit, places)).join(", ");
}

/** "10 × 20 × 30" — extents readout, each span in the document unit. */
export function formatExtents(
  min: Vec3,
  max: Vec3,
  unit: LengthUnit = "mm",
  places?: NumberFormat,
): string {
  return [max.x - min.x, max.y - min.y, max.z - min.z]
    .map((d) => formatLength(d, unit, places))
    .join(" × ");
}

/**
 * DRO cell readout: explicit sign + FIXED decimals, like a machine readout,
 * in the document unit at that unit's readout precision (mm 2, cm 3, in 4,
 * m/ft 5 — the one rule above). A canonical-mm value, converted here:
 * `formatDro(12.5, "mm") → "+12.50"`, `formatDro(25.4, "in") → "+1.0000"`,
 * null (pointer off-plane) → "—". The label beside it names the unit.
 */
export function formatDro(
  valueMm: number | null,
  unit: LengthUnit,
  places: NumberFormat = "auto",
): string {
  if (valueMm === null) return "—";
  if (typeof places === "object") {
    const text = formatLength(valueMm, unit, places);
    return /^~?-/.test(text) ? text : `+${text}`;
  }
  const value = fromMm(valueMm, unit);
  const own = fractionDigits(unit);
  // More than this does not fit the cell.
  const digits = places === "auto" ? own : Math.min(places, Math.max(own, 3));
  const text = Math.abs(value).toFixed(digits);
  // A value that rounds to zero reads "+0.00", never "-0.00".
  const sign = value < 0 && Number(text) !== 0 ? "-" : "+";
  return `${sign}${text}`;
}

/**
 * ISO date-time → "2026-07-11" for the parts register. ISO-8601 calendar
 * form (YYYY-MM-DD) reads as a drawing-register date and stays stable across
 * locales/timezones; a malformed value passes through as "—" rather than
 * throwing.
 */
export function formatDate(iso: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "—";
  return new Date(time).toISOString().slice(0, 10);
}

/** 12994 → "12.7 KiB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${integer.format(bytes)} B`;
  return `${(bytes / 1024).toFixed(1)} KiB`;
}
