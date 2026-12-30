/**
 * How a document writes its sizes: with decimals, as fractions of an inch, or
 * to a number of significant digits. Readouts only: nothing here feeds a field
 * that can be edited, a stored value, or a file.
 *
 * Every formatter takes one {@link NumberFormat}. `"auto"` and a number are the
 * document's decimals, so a caller that knows only those is one already.
 */
import type { components } from "@loft/ts-client/gateway";

import type { DecimalPlaces, LengthUnit } from "./units";

type Document = components["schemas"]["PartResponse"];
export type SizeDisplay = Document["size_display"];
export type FractionDenominator = Document["fraction_denominator"];

export const FRACTION_DENOMINATORS: readonly FractionDenominator[] = [
  2, 4, 8, 16, 32, 64, 128,
];
export const SIGNIFICANT_DIGITS: readonly number[] = [2, 3, 4, 5, 6, 7, 8];

export interface FractionFormat {
  kind: "fractions";
  denominator: number;
  /** `5' 3 1/2"`, not `63 1/2"`. */
  feet: boolean;
  /** For what is no length: an area, a volume, a mass. */
  places: DecimalPlaces;
}
export interface SignificantFormat {
  kind: "significant";
  digits: number;
}
export type NumberFormat = DecimalPlaces | FractionFormat | SignificantFormat;

/** What a document stores about it. */
export type SizeDisplaySettings = Pick<
  Document,
  | "size_display"
  | "fraction_denominator"
  | "significant_digits"
  | "decimal_places"
>;

export const isInches = (unit: LengthUnit): boolean =>
  unit === "in" || unit === "ft";

/** How a document in `unit` writes sizes. Metric has no fractions, so it shows
 * decimals, and the choice waits for the document to be in inches again. */
export function numberFormatOf(
  {
    size_display: display,
    fraction_denominator: denominator,
    significant_digits: digits,
    decimal_places: places,
  }: SizeDisplaySettings,
  unit: LengthUnit,
): NumberFormat {
  if (display === "significant") return { kind: "significant", digits };
  if (display === "decimals" || !isInches(unit)) return places;
  return {
    kind: "fractions",
    denominator,
    feet: display === "feet_fractions",
    places,
  };
}

export const isFractions = (
  format: NumberFormat | undefined,
): format is FractionFormat =>
  typeof format === "object" && format.kind === "fractions";

/** The format of what is no length. */
export function valueFormat(
  format: NumberFormat = "auto",
): DecimalPlaces | SignificantFormat {
  return isFractions(format) ? format.places : format;
}

/** Closer than this (in) is the same size: conversion and the kernel's own
 * arithmetic leave less, and nothing is made to it. */
const SAME_IN = 1e-6;

/** *inches* at the nearest fraction, and what that fraction is worth. */
function nearest(inches: number, { denominator }: FractionFormat) {
  // Halfway rounds up, whichever side conversion left it on.
  const parts = Math.round(Math.abs(inches) * denominator + SAME_IN);
  return { parts, exact: Math.abs(Math.abs(inches) - parts / denominator) };
}

/**
 * *inches* as `11 15/32"` or `5' 3 1/2"`, reduced. `~` before it says that it
 * was rounded to get there.
 */
export function fractionText(inches: number, format: FractionFormat): string {
  const { denominator, feet } = format;
  const { parts, exact } = nearest(inches, format);
  const foot = 12 * denominator;
  const ft = feet ? Math.floor(parts / foot) : 0;
  const rest = parts - ft * foot;
  const whole = Math.floor(rest / denominator);
  let numerator = rest % denominator;
  let under = denominator;
  while (numerator > 0 && numerator % 2 === 0) {
    numerator /= 2;
    under /= 2;
  }
  const fraction = numerator === 0 ? "" : `${numerator}/${under}`;
  const inch =
    whole === 0 && fraction !== ""
      ? fraction
      : `${whole}${fraction === "" ? "" : ` ${fraction}`}`;
  const sign = inches < 0 && parts > 0 ? "-" : "";
  const about = exact > SAME_IN ? "~" : "";
  return `${about}${sign}${ft > 0 ? `${ft}' ` : ""}${inch}"`;
}

/** Smaller than this is arithmetic dust, not a value to give digits of. */
const DUST = 1e-9;

/** *value* to its significant digits, zeros kept (`2.500`), never `1e+3`. */
export function significantText(
  value: number,
  { digits }: SignificantFormat,
  grouped = false,
): string {
  if (Math.abs(value) < DUST) return "0";
  return new Intl.NumberFormat("en-US", {
    minimumSignificantDigits: digits,
    maximumSignificantDigits: digits,
    useGrouping: grouped,
  }).format(value);
}

/**
 * Whether a length, *value* in *unit*, is written as less than it is. An
 * automatic number of decimals is each readout's own business.
 */
export function isRounded(
  value: number,
  unit: LengthUnit,
  format: NumberFormat,
): boolean {
  if (format === "auto") return false;
  if (isFractions(format)) {
    const inches = unit === "ft" ? value * 12 : value;
    return nearest(inches, format).exact > SAME_IN;
  }
  const shown =
    typeof format === "number"
      ? value.toFixed(format)
      : value.toPrecision(format.digits);
  return Math.abs(value - Number(shown)) > SAME_IN;
}

/** The unit beside a length: none beside a fraction, which has its marks. */
export function readoutUnit(unit: LengthUnit, format?: NumberFormat): string {
  return isFractions(format) ? "" : unit;
}
