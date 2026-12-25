/**
 * A dimension's properties, opened by clicking its value on the sheet: decimal
 * places, tolerance, and the text before and after (SolidWorks' dimension
 * PropertyManager, Fusion's Edit Dimension). OK sends one edit; Cancel sends none.
 */
import { useState } from "react";

import { Button, SelectField, TextField } from "@loft/design";
import type { components } from "@loft/ts-client/gateway";

import type { DimensionResponse } from "../../api/drawings";
import {
  DIRECTIONS,
  HOLE_FITS,
  SHAFT_FITS,
  TOLERANCE_LABEL,
  applyDraft,
  decimalsNote,
  draftOf,
  toleranceTypes,
  type DimensionDraft,
  type DraftField,
  type DrawingUnit,
} from "../../drawing/tolerance";
import {
  changedElsewhereMessage,
  sameStored,
} from "../../lib/changedElsewhere";

const PLACES = [
  { value: "auto", label: "Automatic" },
  { value: "0", label: "0" },
  { value: "1", label: "1 (.1)" },
  { value: "2", label: "2 (.12)" },
  { value: "3", label: "3 (.123)" },
  { value: "4", label: "4 (.1234)" },
];

const FITS = [
  { value: "", label: "Choose a class", disabled: true },
  ...HOLE_FITS.map((f) => ({ value: f, label: f, group: "Holes" })),
  ...SHAFT_FITS.map((f) => ({ value: f, label: f, group: "Shafts" })),
];

const SHOWS = [
  { value: "class", label: "Class" },
  { value: "deviations", label: "Class and deviations" },
  { value: "limits", label: "Class and limits" },
];

const UNIT = { mm: "mm", in: "in", deg: "°" } as const;

export function DimensionProperties({
  dimension,
  printed,
  sheetUnit,
  busy,
  onSave,
  onMove,
  onClose,
}: {
  dimension: DimensionResponse;
  /** What the sheet prints for it now. */
  printed: components["schemas"]["ComposedDimText"] | undefined;
  sheetUnit: DrawingUnit;
  busy: boolean;
  onSave: (dimension: DimensionResponse["dimension"]) => void;
  onMove: () => void;
  onClose: () => void;
}) {
  const params = dimension.dimension;
  const [draft, setDraft] = useState<DimensionDraft>(() =>
    draftOf(params, sheetUnit),
  );
  // What the form was opened with: a save writes all of it.
  const [opened, setOpened] = useState(draft);
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState<{
    field: DraftField;
    message: string;
  } | null>(null);
  const set = (change: Partial<DimensionDraft>) => {
    setDraft((now) => ({ ...now, ...change }));
    setError(null);
  };
  const placesNote = decimalsNote(
    draft,
    params,
    printed?.raised_places ?? null,
  );
  const errorOn = (field: DraftField) =>
    error?.field === field ? error.message : null;
  const number = (field: "plusMinus" | "upper" | "lower", name: string) => (
    <TextField
      label={`${name}, ${UNIT[draft.unit]}`}
      data-testid={`dimension-${field}`}
      inputMode="decimal"
      value={draft[field]}
      error={errorOn(field)}
      onChange={(event) => set({ [field]: event.target.value })}
    />
  );

  return (
    <form
      data-testid="dimension-properties"
      aria-label="Dimension properties"
      className="border border-brass/60 bg-anvil"
      onSubmit={(event) => {
        event.preventDefault();
        const stored = draftOf(params, sheetUnit);
        if (!sameStored(opened, stored)) {
          setOpened(stored);
          setChanged(true);
          return;
        }
        const result = applyDraft(params, draft);
        if (result.ok) onSave(result.dimension);
        else setError(result);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <header className="flex items-baseline gap-2 border-b border-hairline px-3 py-2">
        <h2 className="font-display text-2xs uppercase tracking-[0.18em] text-brass">
          Dimension
        </h2>
        <span
          data-testid="dimension-properties-value"
          className="grow truncate text-right font-data text-xs text-mist"
        >
          {printed?.value ?? ""}
        </span>
      </header>
      <div className="flex flex-col gap-2 px-3 py-2.5">
        <SelectField
          autoFocus
          label="Tolerance"
          data-testid="dimension-tolerance-type"
          value={draft.type}
          options={toleranceTypes(params.type).map((type) => ({
            value: type,
            label: TOLERANCE_LABEL[type],
          }))}
          onChange={(event) =>
            set({ type: event.target.value as DimensionDraft["type"] })
          }
        />
        {draft.type === "symmetric"
          ? number("plusMinus", "Plus or minus")
          : null}
        {draft.type === "deviation" || draft.type === "limits" ? (
          <div className="grid grid-cols-2 gap-2">
            {number("upper", "Upper (+)")}
            {number("lower", "Lower (-)")}
          </div>
        ) : null}
        {draft.type === "fit" ? (
          <div className="grid grid-cols-2 gap-2">
            <SelectField
              label="Class"
              data-testid="dimension-fit"
              value={draft.fit}
              options={FITS}
              error={errorOn("fit")}
              onChange={(event) => set({ fit: event.target.value })}
            />
            <SelectField
              label="Show"
              data-testid="dimension-fit-show"
              value={draft.show}
              options={SHOWS}
              onChange={(event) =>
                set({ show: event.target.value as DimensionDraft["show"] })
              }
            />
          </div>
        ) : null}
        {draft.direction === null ? null : (
          <SelectField
            label="Direction"
            data-testid="dimension-direction"
            value={draft.direction}
            options={[...DIRECTIONS]}
            onChange={(event) =>
              set({
                direction: event.target.value as DimensionDraft["direction"],
              })
            }
          />
        )}
        <SelectField
          label="Decimal places"
          data-testid="dimension-precision"
          value={draft.precision}
          options={
            draft.precision === "stored"
              ? [{ value: "stored", label: "As first drawn" }, ...PLACES]
              : PLACES
          }
          onChange={(event) => set({ precision: event.target.value })}
        />
        {placesNote === null ? null : (
          <p
            data-testid="dimension-places-note"
            className="font-body text-xs text-mist"
          >
            {placesNote}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <TextField
            label="Text before"
            data-testid="dimension-prefix"
            placeholder="2X"
            maxLength={40}
            value={draft.prefix}
            onChange={(event) => set({ prefix: event.target.value })}
          />
          <TextField
            label="Text after"
            data-testid="dimension-suffix"
            placeholder="TYP"
            maxLength={40}
            value={draft.suffix}
            onChange={(event) => set({ suffix: event.target.value })}
          />
        </div>
      </div>
      {changed ? (
        <p
          role="alert"
          data-testid="dimension-changed"
          className="px-3 pb-2 font-body text-xs text-flag"
        >
          {changedElsewhereMessage("This dimension")}
        </p>
      ) : null}
      <footer className="flex items-center gap-2 border-t border-hairline px-3 py-2">
        <Button
          type="submit"
          disabled={busy}
          data-testid="dimension-properties-ok"
        >
          OK
        </Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <span className="grow" />
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          data-testid="dimension-properties-move"
          onClick={onMove}
        >
          Move
        </Button>
      </footer>
    </form>
  );
}
