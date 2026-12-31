/**
 * What a gauge writes on its tag and what it reads from it. A gauge's value is
 * canonical mm; the tag shows it as the document does, and opens for typing on
 * the full number in the document's unit.
 */
import {
  formatLength,
  type GaugeTrack,
  isFractions,
  isPartialLength,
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
  // The whole text or nothing: `22 1/2` read by its start would be 22.
  const [, sign, decimal, whole = "0", over, under] =
    NUMBER_RE.exec(text.trim()) ?? [];
  if (sign === undefined) return null;
  const value =
    decimal === undefined
      ? Number(whole) + Number(over) / Number(under)
      : Number(decimal);
  if (!Number.isFinite(value)) return null;
  return sign === "-" ? -value : value;
}

/** `22.5`, `22 1/2` or `3/4`, with or without the degree sign. */
const NUMBER_RE =
  /^([+-]?)(?:(\d+\.?\d*|\.\d+)|(?:(\d+)[ \t]+)?(\d+)\/(\d+))(?:[ \t]*(?:°|deg))?$/;

/** The text in an open cell. */
export interface TypingState {
  /** 0 = the primary cell, 1 = the companion. */
  cell: 0 | 1;
  text: string;
  /** The value the cell opened on: what unreadable text leaves standing. */
  from: number;
  /** The owner has been given a value typed here. */
  asked: boolean;
}

/** *target*'s cell as it opens, on its own value in full. */
export const openedCell = (
  cell: 0 | 1,
  { track, value }: GaugeCell,
): TypingState => ({
  cell,
  text: trackInput(track, value),
  from: value,
  asked: false,
});

/** Give up what was typed: the owner has the value the cell opened on again. */
export function revertTyped(target: GaugeCell, open: TypingState): void {
  if (open.asked) target.onChange(open.from);
}

/**
 * The cell now reads *text*. What the owner holds always follows from it: its
 * value, never snapped but clamped to what the form takes, or the value the
 * cell opened on. So no OK can save the `1` of an unreadable `1-10/3`.
 */
export function typeText(
  target: GaugeCell,
  open: TypingState,
  text: string,
): TypingState {
  const typed = trackTyped(target.track, text);
  if (typed === null) revertTyped(target, open);
  else target.onChange(target.track.clamp(typed));
  return { ...open, text, asked: typed !== null };
}

/** Whether *text* is no value: Enter does nothing. An empty cell gives up. */
export const isUnread = (track: LengthTrack, text: string): boolean =>
  text !== "" && trackTyped(track, text) === null;

/** Unread, and not merely unfinished: said on the cell. */
export const isWrong = (track: LengthTrack, text: string): boolean =>
  isUnread(track, text) && !isPartialLength(text);

/** A tag cell's width in characters: its usual five, or what the text takes. */
export const tagWidth = (text: string): number => Math.max(5, text.length);

/** The keys' steps, exact: a readout could round one to nothing. */
export const trackStep = (track: LengthTrack, value: number): string =>
  track.length?.step(value) ?? track.format(value);
