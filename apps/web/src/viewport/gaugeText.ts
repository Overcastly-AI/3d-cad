/**
 * What a gauge writes on its tag. A gauge's value is canonical mm; the tag
 * shows it as the document does. What is typed there is the panel's to read
 * (`features/gaugeFields`).
 */
import {
  formatLength,
  type GaugeTrack,
  isFractions,
  type LengthUnit,
  type NumberFormat,
} from "@loft/design";

/** A track that shows lengths. An angle or a count has none of it. */
export interface LengthTrack extends GaugeTrack {
  length?: {
    /** The readout carries its own marks, so it stands without a unit. */
    marked: boolean;
    step: (mm: number) => string;
  };
}

/** One value cell on the gauge's tag. */
export interface GaugeCell {
  /** Terse drafting label — "D", "R", "Ø", "A", "N". */
  tagLabel: string;
  /** The panel field it types into (`features/gaugeFields`). */
  field: string;
  value: number;
  track: LengthTrack;
}

/** *track* as one that shows lengths the document's way. */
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
      step: (mm) => formatLength(mm, unit),
    },
  };
}

/** A tag cell's width in characters: its usual five, or what the text takes. */
export const tagWidth = (text: string): number => Math.max(5, text.length);

/** The keys' steps, exact: a readout could round one to nothing. */
export const trackStep = (track: LengthTrack, value: number): string =>
  track.length?.step(value) ?? track.format(value);
