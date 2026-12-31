/**
 * The sheet's own release settings: the unit it prints, the general tolerance the
 * title block states, and the revision table's rows. The title block's and the
 * table's text is typed on the sheet itself; this is where rows are added and a
 * tolerance is chosen. A sheet states no tolerance until the user picks one.
 */
import { useEffect, useState } from "react";

import { Button, SegmentedControl, SelectField, TextField } from "@loft/design";

import type { SheetResponse } from "../../api/drawings";
import {
  PLACE_ROWS,
  generalDraft,
  generalFromDraft,
  nextRevision,
  type GeneralDraft,
  type Revision,
  type SheetEdit,
} from "../../drawing/release";

export const UNITS = [
  { value: "mm" as const, label: "mm", "data-testid": "sheet-unit-mm" },
  { value: "in" as const, label: "Inch", "data-testid": "sheet-unit-in" },
];

const TYPES = [
  { value: "none", label: "None stated" },
  { value: "iso2768", label: "ISO 2768" },
  { value: "decimal_places", label: "By decimal places" },
  { value: "text", label: "Other text" },
];

const LINEAR = [
  { value: "", label: "Choose", disabled: true },
  { value: "f", label: "f (fine)" },
  { value: "m", label: "m (medium)" },
  { value: "c", label: "c (coarse)" },
  { value: "v", label: "v (very coarse)" },
];

const GEOMETRIC = ["", "H", "K", "L"].map((value) => ({
  value,
  label: value === "" ? "Not stated" : value,
}));

function Heading({ children }: { children: string }) {
  return (
    <h3 className="font-display text-2xs uppercase tracking-[0.14em] text-gauge">
      {children}
    </h3>
  );
}

function ToleranceForm({
  sheet,
  busy,
  onEdit,
}: {
  sheet: SheetResponse;
  busy: boolean;
  onEdit: (edit: SheetEdit) => void;
}) {
  const stored = sheet.general_tolerance ?? null;
  const unit = sheet.dimension_unit ?? "mm";
  const [draft, setDraft] = useState<GeneralDraft>(() =>
    generalDraft(stored, unit),
  );
  const [message, setMessage] = useState<string | null>(null);
  // Follow the sheet when it changes under the form (an undo, another sheet).
  const storedKey = JSON.stringify([sheet.id, stored, unit]);
  useEffect(() => {
    setDraft(generalDraft(stored, unit));
    setMessage(null);
  }, [storedKey]);
  const set = (change: Partial<GeneralDraft>) => {
    setDraft((now) => ({ ...now, ...change }));
    setMessage(null);
  };
  const result = generalFromDraft(draft);
  const changed =
    "message" in result ||
    JSON.stringify(generalDraft(result.tolerance, unit)) !==
      JSON.stringify(generalDraft(stored, unit));

  return (
    <form
      id="release-tolerance"
      className="flex flex-col gap-2 border-t border-hairline px-3 py-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        if ("message" in result) setMessage(result.message);
        else onEdit({ general_tolerance: result.tolerance });
      }}
    >
      <SelectField
        label="General tolerance"
        data-testid="general-tolerance-type"
        value={draft.type}
        options={TYPES}
        onChange={(event) =>
          set({ type: event.target.value as GeneralDraft["type"] })
        }
      />
      {draft.type === "iso2768" ? (
        <div className="grid grid-cols-2 gap-2">
          <SelectField
            label="Linear and angular"
            data-testid="general-tolerance-linear"
            value={draft.linear}
            options={LINEAR}
            onChange={(event) => set({ linear: event.target.value })}
          />
          <SelectField
            label="Geometrical"
            data-testid="general-tolerance-geometric"
            value={draft.geometric}
            options={GEOMETRIC}
            onChange={(event) => set({ geometric: event.target.value })}
          />
        </div>
      ) : null}
      {draft.type === "decimal_places" ? (
        <div className="grid grid-cols-2 gap-2">
          {PLACE_ROWS.map((places) => (
            <TextField
              key={places}
              label={`.${"X".repeat(places)} ±, ${draft.unit}`}
              data-testid={`general-tolerance-places-${places}`}
              inputMode="decimal"
              value={draft.places[String(places)] ?? ""}
              onChange={(event) =>
                set({
                  places: {
                    ...draft.places,
                    [String(places)]: event.target.value,
                  },
                })
              }
            />
          ))}
          <TextField
            label="Angles ±, °"
            data-testid="general-tolerance-angle"
            inputMode="decimal"
            value={draft.angle}
            onChange={(event) => set({ angle: event.target.value })}
          />
        </div>
      ) : null}
      {draft.type === "text" ? (
        <TextField
          label="Text"
          data-testid="general-tolerance-text"
          maxLength={200}
          value={draft.text}
          onChange={(event) => set({ text: event.target.value })}
        />
      ) : null}
      {message !== null ? (
        <p role="alert" className="font-body text-xs text-flag">
          {message}
        </p>
      ) : null}
      {changed ? (
        <Button
          type="submit"
          disabled={busy}
          data-testid="general-tolerance-apply"
        >
          Apply
        </Button>
      ) : null}
    </form>
  );
}

function RevisionForm({
  rows,
  busy,
  onEdit,
}: {
  rows: readonly Revision[];
  busy: boolean;
  onEdit: (edit: SheetEdit) => void;
}) {
  const [description, setDescription] = useState("");
  const [by, setBy] = useState("");
  // The next letter is an offer: typing over it wins.
  const [typed, setTyped] = useState<string | null>(null);
  const revision = (typed ?? nextRevision(rows)).trim();
  return (
    <div className="flex flex-col gap-2 border-t border-hairline px-3 py-2.5">
      <Heading>Revisions</Heading>
      {rows.length > 0 ? (
        <ul className="divide-y divide-hairline">
          {rows.map((row, i) => (
            <li
              key={i}
              data-testid="revision-row"
              className="flex items-baseline gap-2 py-1"
            >
              <span className="w-6 shrink-0 font-data text-xs text-mist">
                {row.revision}
              </span>
              <span className="grow truncate font-body text-2xs text-gauge">
                {row.description}
              </span>
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                data-testid="revision-remove"
                aria-label={`Remove revision ${row.revision}`}
                onClick={() =>
                  onEdit({ revisions: rows.filter((_, at) => at !== i) })
                }
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (revision === "") return;
          onEdit({
            revisions: [
              ...rows,
              {
                revision,
                description: description.trim(),
                date: new Date().toLocaleDateString("sv-SE"),
                by: by.trim(),
              },
            ],
          });
          setTyped(null);
          setDescription("");
        }}
      >
        <div className="grid grid-cols-[4rem_1fr] gap-2">
          <TextField
            label="Rev"
            data-testid="revision-letter"
            maxLength={10}
            value={typed ?? nextRevision(rows)}
            onChange={(event) => setTyped(event.target.value)}
          />
          <TextField
            label="By"
            data-testid="revision-by"
            maxLength={40}
            value={by}
            onChange={(event) => setBy(event.target.value)}
          />
        </div>
        <TextField
          label="What changed"
          data-testid="revision-description"
          maxLength={200}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
        <Button
          type="submit"
          disabled={busy || revision === ""}
          data-testid="revision-add"
        >
          Add revision
        </Button>
      </form>
    </div>
  );
}

export function ReleasePanel({
  sheet,
  busy,
  onEdit,
}: {
  sheet: SheetResponse;
  busy: boolean;
  onEdit: (edit: SheetEdit) => void;
}) {
  return (
    <section
      data-testid="release-panel"
      aria-label="Release"
      className="border border-hairline bg-anvil"
    >
      <header className="border-b border-hairline px-3 py-2">
        <h2 className="font-display text-2xs uppercase tracking-[0.18em] text-gauge">
          Release
        </h2>
        <p className="mt-1 font-body text-2xs text-gauge">
          Click a title block or revision cell on the sheet to type in it.
        </p>
      </header>
      <SegmentedControl
        label="Dimensions in"
        value={sheet.dimension_unit ?? "mm"}
        options={UNITS}
        disabled={busy}
        onChange={(dimension_unit) => onEdit({ dimension_unit })}
        className="px-3 py-2.5"
      />
      <ToleranceForm sheet={sheet} busy={busy} onEdit={onEdit} />
      <RevisionForm rows={sheet.revisions ?? []} busy={busy} onEdit={onEdit} />
    </section>
  );
}
