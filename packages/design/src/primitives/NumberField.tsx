import type { InputHTMLAttributes, ReactNode, Ref } from "react";
import { useId } from "react";

import { cx } from "../cx";
import { FieldRow } from "./FieldRow";

export interface NumberFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "id"
> {
  /** Visible cell label, e.g. "X". */
  label: string;
  /** Unit suffix rendered inside the cell, e.g. "mm". */
  unit?: string;
  /** Validation message; sets aria-invalid + flag styling when present. */
  error?: string | null;
  /**
   * `primary` marks THE parametric handle of the feature being authored — the
   * hole's diameter, the extrude's distance: the one number the modeller came
   * to type. It reads at DRO scale in brass over a comfortable target, so a
   * card of a dozen inputs still has an obvious point of entry (UI-W4).
   *
   * Exactly one per editor. Boldness is spent in one place (design mandate);
   * a card with two primaries has none.
   */
  emphasis?: "default" | "primary";
  /**
   * `inline` sets the caption BESIDE the cell instead of above it (`FieldRow`)
   * — the dense title-block anatomy, roughly halving the row on a form of short
   * values (FB-19). `stacked` is the default: the idiom is adopted per editor,
   * never applied to twelve of them by changing a default.
   */
  layout?: "stacked" | "inline";
  /**
   * Handle on the cell itself — same reason as {@link ExpressionFieldProps.ref}:
   * an UNCONTROLLED cell (the browser owns the text, so keystrokes typed faster
   * than React can commit are never restored over) is only readable through the
   * node, and the primitive owns the node.
   */
  ref?: Ref<HTMLInputElement>;
  /**
   * The cell holds a FORMULA (`H/2`), not a number: an italic brass `fx` is
   * engraved at its head, Fusion's mark for a driven value (PART-PARAMETERS).
   */
  formula?: boolean;
  /**
   * What the formula comes to (`= 10 mm`), set in brass at the cell's tail in
   * place of the unit (the hint carries its own). Hidden while `error` shows.
   */
  hint?: ReactNode;
  /** Test hook on the hint. */
  hintTestId?: string;
}

/**
 * Unit-aware numeric input cell (keyboard-first: decimal inputMode, all
 * styling token-driven). Lives in the design system so app code never
 * restyles a raw <input>.
 */
export function NumberField({
  label,
  unit,
  error,
  className,
  emphasis = "default",
  layout = "stacked",
  ref,
  formula = false,
  hint,
  hintTestId,
  ...rest
}: NumberFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const invalid = Boolean(error);
  const primary = emphasis === "primary";
  const showHint = !invalid && hint !== undefined && hint !== null;
  // The cell itself is written ONCE and reused by both layouts — the only thing
  // a layout changes is where the caption sits, so the carbide inset, the brass
  // focus ring and the flag state cannot drift apart between the two.
  const cell = (
    <div
      className={cx(
        "flex w-full items-baseline gap-1 rounded-sm border bg-carbide px-2",
        "focus-within:outline focus-within:outline-2 focus-within:outline-offset-1",
        // A default cell's vertical padding lives on the INPUT, not here: the
        // input is the only thing a click focuses, and padded from outside it
        // measured 21 px tall inside a 31 px cell, under the 24 px target
        // floor (caught when the extrude editor grew its first default field,
        // the Twist). Moved inside, the cell draws exactly as before (31 px)
        // and the input spans its full height (29 px).
        primary ? "min-h-target py-0.5" : null,
        invalid
          ? "border-flag focus-within:outline-flag"
          : primary
            ? "border-brass/60 focus-within:outline-brass"
            : "border-etch focus-within:outline-brass",
      )}
    >
      {formula ? (
        <span
          aria-hidden="true"
          data-formula-mark=""
          className="shrink-0 select-none font-data text-xs italic text-brass"
        >
          fx
        </span>
      ) : null}
      <input
        id={id}
        ref={ref}
        type="text"
        inputMode="decimal"
        // What the app's keys read to know a number is being typed here.
        data-value-field={emphasis}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId : showHint ? hintId : undefined}
        className={cx(
          "w-full min-w-0 bg-transparent font-data outline-none placeholder:text-gauge",
          primary ? "text-lg text-brass" : "py-1 text-md text-mist",
        )}
        {...rest}
      />
      {showHint ? (
        <span
          id={hintId}
          data-testid={hintTestId}
          className="shrink-0 select-none whitespace-nowrap font-data text-xs text-brass tabular-nums"
        >
          {hint}
        </span>
      ) : unit ? (
        <span className="font-body text-xs text-gauge select-none">{unit}</span>
      ) : null}
    </div>
  );

  if (layout === "inline") {
    return (
      <FieldRow
        label={label}
        htmlFor={id}
        error={error}
        errorId={errorId}
        className={className}
      >
        {cell}
      </FieldRow>
    );
  }

  return (
    <div className={cx("flex flex-col gap-0.5", className)}>
      <label
        htmlFor={id}
        className={cx(
          "text-gauge",
          primary
            ? "font-display text-2xs uppercase tracking-[0.18em]"
            : "font-body text-xs",
        )}
      >
        {label}
      </label>
      {cell}
      {invalid ? (
        <p id={errorId} className="font-body text-xs text-flag" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
