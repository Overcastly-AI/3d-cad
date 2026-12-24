/**
 * The ways to make a sheet's views fit: a larger sheet, or a smaller scale. Each was
 * measured by composing the sheet at it; the user takes one, or neither.
 */
import type { SheetResponse } from "../api/drawings";
import {
  fitChoices,
  type Scale,
  type SheetFit,
  type SheetFitOption,
} from "../drawing/setup";

export interface FitOffersProps {
  /** The measured answer; undefined while it is being worked out. */
  fit: SheetFit | undefined;
  failed: boolean;
  sheet: SheetResponse;
  scale: Scale;
  busy: boolean;
  onTake: (option: SheetFitOption) => void;
}

export function FitOffers({
  fit,
  failed,
  sheet,
  scale,
  busy,
  onTake,
}: FitOffersProps) {
  const choices = fit === undefined ? [] : fitChoices(fit, sheet, scale);
  const said = failed
    ? "No fit could be worked out"
    : fit === undefined
      ? "Working out a fit…"
      : fit.fits
        ? "Everything fits"
        : choices.length === 0
          ? "No standard sheet or scale fits these views. Move them, or give one a scale of its own"
          : "To make everything fit:";
  return (
    <div
      data-testid="sheet-fit"
      className="flex flex-wrap items-center gap-x-3 gap-y-1"
    >
      <span role="status" className="font-body text-xs text-gauge">
        {said}
      </span>
      {choices.map(({ option, label }) => (
        <button
          key={label}
          type="button"
          disabled={busy}
          data-testid="sheet-fit-option"
          onClick={() => onTake(option)}
          className="rounded-sm px-1.5 py-0.5 font-body text-xs text-brass transition-colors duration-fast hover:text-mist focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass disabled:pointer-events-none disabled:opacity-40"
        >
          {label}
        </button>
      ))}
    </div>
  );
}
