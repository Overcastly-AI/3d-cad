/** The parts the right panel's cards are made of. */
import { CaretDownIcon, CloseIcon, cx } from "@loft/design";
import type { ReactNode } from "react";

import type { LookKey } from "@loft/design/looks";
import { LookSwatch } from "../LookSwatch";

const FOCUS =
  "outline-none focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass";

/** What the card is about: its kind, then its name. */
export function PanelHead({
  kind,
  name,
  onClear,
}: {
  kind: string;
  name: string;
  /** Selects nothing. Absent when nothing is selected. */
  onClear?: (() => void) | undefined;
}) {
  return (
    // The corner is the panel's own collapse tab.
    <div className="flex items-start gap-2 py-2 pl-3 pr-8">
      <div className="min-w-0 grow">
        <p className="font-display text-2xs uppercase tracking-[0.18em] text-gauge">
          {kind}
        </p>
        <h2
          className="break-words font-body text-sm font-medium text-mist"
          data-testid="panel-subject"
        >
          {name}
        </h2>
      </div>
      {onClear === undefined ? null : (
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear selection"
          title="Clear selection (Esc)"
          data-testid="clear-selection"
          className={cx(
            "flex min-h-target-dense min-w-target-dense shrink-0 items-center justify-center rounded-sm text-gauge transition-colors duration-fast hover:text-mist",
            FOCUS,
          )}
        >
          <CloseIcon size={14} />
        </button>
      )}
    </div>
  );
}

/** What a thing is made of or looks like. It opens the picker on that thing. */
export function MaterialButton({
  label,
  look,
  name,
  note,
  noteTestId,
  value,
  onClick,
  "data-testid": testId,
}: {
  /** What the button says before the name: "Material of Body 2". */
  label: string;
  look: LookKey;
  name: string;
  note?: string | null | undefined;
  noteTestId?: string;
  /** The stored key, for tests to read. */
  value?: string | null;
  onClick: () => void;
  "data-testid": string;
}) {
  return (
    <div className="px-3 pb-2">
      <button
        type="button"
        onClick={onClick}
        aria-label={`${label}: ${name}. Change`}
        aria-haspopup="dialog"
        data-testid={testId}
        data-value={value ?? ""}
        className={cx(
          "flex w-full items-center gap-2.5 rounded-sm border border-hairline bg-carbide px-2 py-1 text-left transition-colors duration-fast hover:border-gauge",
          FOCUS,
        )}
      >
        <LookSwatch look={look} size="row" />
        <span className="min-w-0 grow">
          <span className="block break-words font-body text-sm text-mist">
            {name}
          </span>
          {note == null ? null : (
            <span
              className="block break-words font-body text-xs text-gauge"
              data-testid={noteTestId}
            >
              {note}
            </span>
          )}
        </span>
        <CaretDownIcon size={14} className="shrink-0 text-gauge" />
      </button>
    </div>
  );
}

/** The number people look for first. */
export function BigNumber({
  label,
  unit,
  children,
  "data-testid": testId,
}: {
  label: string;
  unit: string;
  children: ReactNode;
  "data-testid": string;
}) {
  return (
    <div
      className="flex min-h-target items-baseline gap-2 px-3"
      data-testid={testId}
    >
      <span className="grow font-body text-xs text-gauge">{label}</span>
      <span className="font-data text-lg tabular-nums text-mist">
        {children}
      </span>
      <span className="font-body text-xs text-gauge">{unit}</span>
    </div>
  );
}

/** A label, and one or more things to go to. */
export function LinkRow({
  label,
  links,
}: {
  label: string;
  links: readonly {
    key: string;
    text: string;
    onClick: () => void;
    "data-testid": string;
  }[];
}) {
  if (links.length === 0) return null;
  return (
    <div className="flex min-h-target-dense items-start gap-2 px-3">
      <span className="flex min-h-target-dense shrink-0 items-center font-body text-xs text-gauge">
        {label}
      </span>
      <span className="flex min-w-0 grow flex-wrap justify-end gap-x-3">
        {links.map(({ key, text, ...rest }) => (
          <button
            key={key}
            type="button"
            title={text}
            className={cx(
              "min-h-target-dense min-w-target-dense max-w-full truncate rounded-sm text-right font-body text-xs text-brass hover:underline",
              FOCUS,
            )}
            {...rest}
          >
            {text}
          </button>
        ))}
      </span>
    </div>
  );
}

export const CARD_NOTE = "px-3 pb-1 font-body text-xs text-gauge";
export const CARD_ACTIONS = "flex flex-wrap gap-2 px-3 py-2";
