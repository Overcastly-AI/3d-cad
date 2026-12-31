/**
 * "Show sizes as": how a document writes its lengths, and how finely. The same
 * fields set it for the open document and for the user's new ones.
 */
import {
  DECIMAL_PLACES,
  type DecimalPlaces,
  formatLength,
  FRACTION_DENOMINATORS,
  isFractions,
  isInches,
  type LengthUnit,
  numberFormatOf,
  SelectField,
  SIGNIFICANT_DIGITS,
  type SizeDisplaySettings,
} from "@loft/design";
import { Fragment } from "react";

import { formatLength as formatReadout } from "../lib/format";

/** One of them: what is chosen, and how to choose another. */
export interface SizeDisplayField<T> {
  value: T;
  busy?: boolean;
  error?: string | null;
  choose: (value: T) => void;
}
export type SizeDisplayControls = {
  [K in keyof SizeDisplaySettings]: SizeDisplayField<SizeDisplaySettings[K]>;
};

/** What a machinist calls that many decimals of an inch. */
const INCH_PLACES: Partial<Record<DecimalPlaces, string>> = {
  2: "2 (.01, hundredths)",
  3: "3 (.001, thousandths)",
  4: "4 (.0001, tenths)",
};

/** 5' 3 15/32": it shows feet, and a fraction 1/16 has to round. */
const EXAMPLE_MM = 63.46875 * 25.4;

export function SizeDisplayFields({
  unit,
  fields,
  testId,
}: {
  unit: LengthUnit;
  fields: SizeDisplayControls;
  /** `document` gives `document-size-display-select`, ... */
  testId: string;
}) {
  const { size_display, decimal_places, fraction_denominator } = fields;
  const { significant_digits } = fields;
  const inches = isInches(unit);
  const format = numberFormatOf(
    {
      size_display: size_display.value,
      decimal_places: decimal_places.value,
      fraction_denominator: fraction_denominator.value,
      significant_digits: significant_digits.value,
    },
    unit,
  );
  const display =
    !inches && size_display.value !== "significant"
      ? "decimals"
      : size_display.value;
  const places = decimal_places.value;
  const cell = <T,>({ busy = false, error = null }: SizeDisplayField<T>) => ({
    "aria-busy": busy,
    error,
  });
  return (
    <Fragment>
      <SelectField
        label="Show sizes as"
        data-testid={`${testId}-size-display-select`}
        {...cell(size_display)}
        value={display}
        options={[
          { value: "decimals", label: "Decimal places" },
          ...(inches
            ? [
                { value: "fractions", label: "Fractions, in inches" },
                {
                  value: "feet_fractions",
                  label: "Fractions, in feet and inches",
                },
              ]
            : []),
          { value: "significant", label: "Significant digits" },
        ]}
        onChange={(event) =>
          size_display.choose(
            event.target.value as SizeDisplaySettings["size_display"],
          )
        }
      />
      {display === "decimals" ? (
        <SelectField
          label="Decimal places"
          data-testid={`${testId}-decimals-select`}
          {...cell(decimal_places)}
          value={String(places)}
          options={[
            ...DECIMAL_PLACES,
            // Set through the API, or by an earlier version.
            ...(DECIMAL_PLACES.includes(places) ? [] : [places]),
          ].map((n) => ({
            value: String(n),
            label:
              n === "auto"
                ? "Automatic"
                : ((unit === "in" ? INCH_PLACES[n] : undefined) ?? String(n)),
          }))}
          onChange={(event) => {
            const chosen = event.target.value;
            decimal_places.choose(chosen === "auto" ? chosen : Number(chosen));
          }}
        />
      ) : display === "significant" ? (
        <SelectField
          label="Digits"
          data-testid={`${testId}-digits-select`}
          {...cell(significant_digits)}
          value={String(significant_digits.value)}
          options={SIGNIFICANT_DIGITS.map((n) => ({
            value: String(n),
            label: String(n),
          }))}
          onChange={(event) =>
            significant_digits.choose(Number(event.target.value))
          }
        />
      ) : (
        <SelectField
          label="To the nearest"
          data-testid={`${testId}-fraction-select`}
          {...cell(fraction_denominator)}
          value={String(fraction_denominator.value)}
          options={FRACTION_DENOMINATORS.map((n) => ({
            value: String(n),
            label: `1/${n}"`,
          }))}
          onChange={(event) => {
            const chosen = FRACTION_DENOMINATORS.find(
              (n) => String(n) === event.target.value,
            );
            if (chosen !== undefined) fraction_denominator.choose(chosen);
          }}
        />
      )}
      <p
        className="font-body text-xs text-gauge"
        data-testid={`${testId}-size-example`}
      >
        {formatLength(EXAMPLE_MM, unit, { maxFractionDigits: 6 })} is shown as{" "}
        <span className="whitespace-nowrap font-data text-mist">
          {formatReadout(EXAMPLE_MM, unit, format)}
          {isFractions(format) ? "" : ` ${unit}`}
        </span>
        {isFractions(format)
          ? ". A ~ marks a size that was rounded; point at it for the exact one."
          : ""}
      </p>
    </Fragment>
  );
}
