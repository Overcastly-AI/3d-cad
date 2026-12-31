/**
 * What a gauge writes on its tag and what it reads from it. A gauge's value is
 * canonical mm; the tag shows it as the document does, and opens for typing on
 * the full number in the document's unit.
 */
import {
  formatLength,
  type GaugeTrack,
  isFractions,
  type LengthUnit,
  type NumberFormat,
} from "@loft/design";

import {
  carpenterHint,
  lengthInputValue,
  parseSignedLengthMm,
} from "../units/length";

/** A track that shows and takes lengths. An angle or a count has none of it. */
export interface LengthTrack extends GaugeTrack {
  length?: {
    /** The readout carries its own marks, so it stands without a unit. */
    marked: boolean;
    input: (mm: number) => string;
    parse: (text: string) => number | null;
    /** What was understood, when it is not what was typed. */
    echo: (text: string) => string | null;
    step: (mm: number) => string;
  };
}

/** One value cell on the gauge's tag. */
export interface GaugeCell {
  /** Terse drafting label — "D", "R", "Ø", "A", "N". */
  tagLabel: string;
  value: number;
  onChange: (value: number) => void;
  track: LengthTrack;
  min: number;
  max: number;
}

/** *track* as one that shows lengths the document's way, and takes them typed. */
export function withLengths(
  track: GaugeTrack,
  unit: LengthUnit,
  places: NumberFormat = "auto",
): LengthTrack {
  return {
    ...track,
    format: (mm, opts) =>
      formatLength(mm, unit, { ...opts, decimalPlaces: places }),
    length: {
      marked: isFractions(places),
      input: (mm) => lengthInputValue(mm, unit),
      parse: (text) => parseSignedLengthMm(text, unit),
      echo: (text) => carpenterHint(text, unit),
      step: (mm) => formatLength(mm, unit),
    },
  };
}

/** The text a cell opens with. */
export const trackInput = (track: LengthTrack, value: number): string =>
  track.length?.input(value) ?? track.format(value, { unitSuffix: false });

/** What typed text comes to, or null while it is no value. */
export function trackTyped(track: LengthTrack, text: string): number | null {
  if (track.length !== undefined) return track.length.parse(text);
  const value = Number.parseFloat(text);
  return Number.isFinite(value) ? value : null;
}

/** A tag cell's width in characters: its usual five, or what the text takes. */
export const tagWidth = (text: string): number => Math.max(5, text.length);

/** The keys' steps, exact: a readout could round one to nothing. */
export const trackStep = (track: LengthTrack, value: number): string =>
  track.length?.step(value) ?? track.format(value);
