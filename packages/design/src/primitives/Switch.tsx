import { cx } from "../cx";

export interface SwitchProps {
  /** Accessible name: what it turns on, e.g. "Construction". */
  label: string;
  checked: boolean;
  /** Called with the NEXT state on toggle. */
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Id of the text that says what it does. */
  "aria-describedby"?: string;
  "data-testid"?: string;
}

/**
 * On or off, at once: for a setting that takes effect when flipped. A choice
 * confirmed later by a form's button is a `Checkbox`. The name sits beside it
 * in the caller's row, so the switch itself carries it for a screen reader.
 */
export function Switch({
  label,
  checked,
  onChange,
  disabled = false,
  ...rest
}: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "group flex min-h-target-dense shrink-0 items-center",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass",
        disabled && "cursor-not-allowed opacity-40",
      )}
      {...rest}
    >
      <span
        aria-hidden
        className={cx(
          "flex h-6 w-10 items-center border bg-carbide px-[3px] transition-colors duration-fast",
          "rounded-[12px]",
          checked ? "border-brass" : "border-etch group-hover:border-gauge",
        )}
      >
        <span
          className={cx(
            "h-4 w-4 rounded-[8px] transition-transform duration-fast motion-reduce:transition-none",
            checked ? "translate-x-4 bg-brass" : "bg-gauge",
          )}
        />
      </span>
    </button>
  );
}
