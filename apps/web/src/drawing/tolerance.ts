/**
 * The dimension properties form, without React: a stored dimension's precision,
 * tolerance and text as the strings the user edits, and back again.
 *
 * Nothing here is ever filled in for the user: choosing "Symmetric" leaves the
 * value empty until they type one, because a tolerance the user did not state
 * must never reach a print.
 */
import type { components } from "@loft/ts-client/gateway";

import type { DimensionParams, SheetResponse } from "../api/drawings";

type Schemas = components["schemas"];
export type FitClass = Schemas["FitTolerance"]["fit"];
export type Tolerance = NonNullable<DimensionParams["tolerance"]>;
export type ToleranceType = Tolerance["type"];
export type DrawingUnit = NonNullable<SheetResponse["dimension_unit"]>;
type ToleranceUnit = Schemas["SymmetricTolerance"]["unit"];

/** Hole classes, then shaft classes: the ISO 286 table the server holds. */
export const HOLE_FITS = [
  "H7",
  "H8",
  "H9",
  "H11",
  "H6",
  "H10",
  "D9",
  "D10",
  "E8",
  "E9",
  "F7",
  "F8",
  "G6",
  "G7",
  "JS6",
  "K6",
  "K7",
  "M7",
  "N7",
  "N9",
  "P7",
  "P9",
  "R7",
  "S7",
] as const satisfies readonly FitClass[];

export const SHAFT_FITS = [
  "g6",
  "h6",
  "h7",
  "f7",
  "k6",
  "n6",
  "p6",
  "s6",
  "c11",
  "d9",
  "d10",
  "e8",
  "f6",
  "g5",
  "h5",
  "h8",
  "h9",
  "h10",
  "h11",
  "js6",
  "k5",
  "m5",
  "m6",
  "r6",
  "u6",
] as const satisfies readonly FitClass[];

/** Fails to compile when the server offers a fit the two lists leave out. */
type Missing = Exclude<
  FitClass,
  (typeof HOLE_FITS)[number] | (typeof SHAFT_FITS)[number]
>;
const NONE_MISSING: Missing extends never ? true : never = true;
void NONE_MISSING;

export const TOLERANCE_LABEL: Record<ToleranceType | "none", string> = {
  none: "None",
  symmetric: "Symmetric (±)",
  deviation: "Deviation (+/-)",
  limits: "Limits",
  basic: "Basic (boxed)",
  reference: "Reference (in brackets)",
  fit: "ISO 286 fit",
};

/** The tolerance types a dimension takes: a fit needs a size, not an angle. */
export function toleranceTypes(
  type: DimensionParams["type"],
): (ToleranceType | "none")[] {
  const all: (ToleranceType | "none")[] = [
    "none",
    "symmetric",
    "deviation",
    "limits",
    "basic",
    "reference",
  ];
  const fits = ["linear", "diameter", "hole_callout"].includes(type);
  return fits ? [...all, "fit"] : all;
}

/** What a distance between two points may be measured along. */
export const DIRECTIONS = [
  { value: "horizontal", label: "Horizontal" },
  { value: "vertical", label: "Vertical" },
  { value: "aligned", label: "Point to point" },
] as const;
type Direction = (typeof DIRECTIONS)[number]["value"];

/** The direction of a distance between two points; null for any other dimension. */
function directionOf(dimension: DimensionParams): Direction | null {
  if (dimension.type !== "linear") return null;
  const { measurement } = dimension;
  return measurement.mode === "point_to_point" ||
    measurement.mode === "centre_to_centre"
    ? (measurement.orientation ?? "aligned")
    : null;
}

/** `dimension` measured along `direction`. Turned, it is placed afresh. */
function turned(
  dimension: DimensionParams,
  direction: Direction | null,
): DimensionParams {
  if (direction === null || direction === directionOf(dimension)) {
    return dimension;
  }
  const next = {
    ...dimension,
    measurement: {
      ...(dimension as Extract<DimensionParams, { type: "linear" }>)
        .measurement,
      orientation: direction,
    },
  } as DimensionParams;
  delete next.placement;
  return next;
}

export interface DimensionDraft {
  direction: Direction | null;
  /** "auto", "0".."4", or "stored" for a dimension older than the choice. */
  precision: string;
  type: ToleranceType | "none";
  plusMinus: string;
  upper: string;
  lower: string;
  unit: ToleranceUnit;
  fit: string;
  show: Schemas["FitTolerance"]["show"];
  prefix: string;
  suffix: string;
}

export function draftOf(
  dimension: DimensionParams,
  sheetUnit: DrawingUnit,
): DimensionDraft {
  const tol = dimension.tolerance ?? null;
  const angular = dimension.type === "angular";
  const banded =
    tol !== null && (tol.type === "deviation" || tol.type === "limits");
  return {
    direction: directionOf(dimension),
    precision:
      dimension.precision === null || dimension.precision === undefined
        ? "stored"
        : String(dimension.precision),
    type: tol?.type ?? "none",
    plusMinus: tol?.type === "symmetric" ? String(tol.plus_minus) : "",
    upper: banded ? String(tol.upper) : "",
    lower: banded ? String(tol.lower) : "",
    // A stored tolerance keeps the unit it was typed in: converting it here
    // would round a number the user stated exactly.
    unit:
      tol !== null && "unit" in tol
        ? (tol.unit ?? "mm")
        : angular
          ? "deg"
          : sheetUnit,
    fit: tol?.type === "fit" ? tol.fit : "",
    show: tol?.type === "fit" ? (tol.show ?? "class") : "class",
    prefix: dimension.prefix ?? "",
    suffix: dimension.suffix ?? "",
  };
}

/**
 * What the form says when a tolerance overrules the chosen decimals: rounding
 * 40.05 ±0.05 to 40.0 would move the whole band, so the sheet prints 40.05.
 */
export function decimalsNote(
  draft: DimensionDraft,
  dimension: DimensionParams,
  raisedPlaces: number | null,
): string | null {
  if (!/^\d$/.test(draft.precision)) return null;
  if (["none", "basic", "reference"].includes(draft.type)) return null;
  const saved = String(dimension.precision) === draft.precision;
  return saved && raisedPlaces !== null
    ? `Printed with ${raisedPlaces}: rounding to ${draft.precision} would move the tolerance.`
    : "More are printed if rounding would move the tolerance.";
}

/** A typed tolerance value: ".005", "+0.1", "0,05". Null when it is not one. */
export function parseDeviation(text: string): number | null {
  const plain = text.trim().replace(/^\+/, "").replace(",", ".");
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(plain)) return null;
  const value = Number(plain);
  return Object.is(value, -0) ? 0 : value;
}

export type DraftField = "plusMinus" | "upper" | "lower" | "fit";
export type DraftResult =
  | { ok: true; dimension: DimensionParams }
  | { ok: false; field: DraftField; message: string };

function toleranceOf(
  draft: DimensionDraft,
): { tolerance: Tolerance | null } | { field: DraftField; message: string } {
  const { type, unit } = draft;
  if (type === "none") return { tolerance: null };
  if (type === "basic" || type === "reference") return { tolerance: { type } };
  if (type === "symmetric") {
    const value = parseDeviation(draft.plusMinus);
    if (value === null || value <= 0) {
      return { field: "plusMinus", message: "Type a value above 0." };
    }
    return { tolerance: { type, plus_minus: value, unit } };
  }
  if (type === "fit") {
    const fit = [...HOLE_FITS, ...SHAFT_FITS].find((f) => f === draft.fit);
    if (fit === undefined) return { field: "fit", message: "Choose a class." };
    return { tolerance: { type, fit, show: draft.show } };
  }
  const upper = parseDeviation(draft.upper);
  if (upper === null) return { field: "upper", message: "Type a number." };
  const lower = parseDeviation(draft.lower);
  if (lower === null) return { field: "lower", message: "Type a number." };
  if (upper <= lower) {
    return {
      field: "lower",
      message: "Must be below the upper one. Type a minus sign for less.",
    };
  }
  return { tolerance: { type, upper, lower, unit } };
}

/** The whole dimension with the draft applied: what the edit sends. */
export function applyDraft(
  dimension: DimensionParams,
  draft: DimensionDraft,
): DraftResult {
  const result = toleranceOf(draft);
  if ("field" in result) return { ok: false, ...result };
  const precision =
    draft.precision === "auto"
      ? ("auto" as const)
      : draft.precision === "stored"
        ? null
        : (Number(draft.precision) as 0 | 1 | 2 | 3 | 4);
  // Unset fields are left out, as the server writes them.
  const rest = { ...turned(dimension, draft.direction) };
  delete rest.tolerance;
  delete rest.prefix;
  delete rest.suffix;
  return {
    ok: true,
    dimension: {
      ...rest,
      precision,
      ...(result.tolerance === null ? {} : { tolerance: result.tolerance }),
      ...(draft.prefix.trim() === "" ? {} : { prefix: draft.prefix.trim() }),
      ...(draft.suffix.trim() === "" ? {} : { suffix: draft.suffix.trim() }),
    } as DimensionParams,
  };
}
