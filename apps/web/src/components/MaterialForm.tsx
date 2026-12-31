/**
 * A material of the user's own, in the picker's panel: its name, its density as
 * they type it, where that is from, and a look from the library's.
 */
import { Button, cx, SelectField, TextField } from "@loft/design";
import { isLookKey, type LookKey } from "@loft/design/looks";
import { type KeyboardEvent, useState } from "react";

import type { DensityUnit, MaterialFields } from "../api/ownMaterials";
import { LOOK_ITEMS } from "../features/materialPick";
import {
  DENSITY_UNITS,
  densityIn,
  densitySymbol,
  readDensity,
} from "../features/ownMaterials";
import { LookGrid } from "./LookGrid";

const UNITS = DENSITY_UNITS.map((unit) => ({
  value: unit,
  label: densitySymbol(unit),
}));
const NOTE = "font-body text-xs text-gauge";

export function MaterialForm({
  start,
  editing,
  onSave,
  onCancel,
  onTryLook,
  onPutBack,
}: {
  start: MaterialFields;
  /** Changing one the user has, rather than making one. */
  editing: boolean;
  /** Resolves to why it was not saved, or null. */
  onSave: (fields: MaterialFields) => Promise<string | null>;
  onCancel: () => void;
  onTryLook: (look: LookKey) => void;
  onPutBack: () => void;
}) {
  const [fields, setFields] = useState(start);
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  /** Nothing is wrong with a field until the user has been in it. */
  const [asked, setAsked] = useState(false);
  const set = (change: Partial<MaterialFields>) => {
    setRefused(null);
    setFields((now) => ({ ...now, ...change }));
  };
  const density = readDensity(fields.density_text, fields.density_unit);
  const problem = "problem" in density ? density.problem : null;
  const nameless = fields.name.trim() === "";
  const save = async () => {
    setAsked(true);
    if (saving || nameless || problem !== null) return;
    setSaving(true);
    const why = await onSave({
      ...fields,
      name: fields.name.trim(),
      density_text: fields.density_text.trim(),
      source_text: fields.source_text.trim(),
    });
    // Saved, it is gone from the panel.
    if (why !== null) {
      setRefused(why);
      setSaving(false);
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onCancel();
  };
  return (
    <form
      noValidate
      aria-label={editing ? "Edit material" : "New material"}
      data-testid="material-form"
      className="flex min-h-0 grow flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div
        className="flex shrink-0 flex-col gap-2 border-b border-hairline px-3 py-2"
        onKeyDown={onKeyDown}
      >
        <TextField
          label="Name"
          autoFocus
          maxLength={80}
          value={fields.name}
          error={asked && nameless ? "Give it a name." : null}
          data-testid="material-form-name"
          onChange={(event) => set({ name: event.target.value })}
          onFocus={(event) => event.target.select()}
        />
        <div>
          <div className="flex items-end gap-2">
            <TextField
              label="Density"
              className="min-w-0 grow"
              inputMode="decimal"
              autoComplete="off"
              maxLength={20}
              value={fields.density_text}
              error={asked && problem !== null ? problem : null}
              data-testid="material-form-density"
              onChange={(event) => set({ density_text: event.target.value })}
            />
            <SelectField
              label="Density unit"
              hideLabel
              className="shrink-0"
              options={UNITS}
              value={fields.density_unit}
              data-testid="material-form-unit"
              onChange={(event) =>
                set({ density_unit: event.target.value as DensityUnit })
              }
            />
          </div>
          <p className={cx(NOTE, "pt-0.5")} data-testid="material-form-equals">
            {problem !== null || !("kgM3" in density)
              ? "As a data sheet gives it."
              : fields.density_unit === "kg/m3"
                ? `${densityIn(density.kgM3, "lb/in3")} lb/in³`
                : `${densityIn(density.kgM3, "kg/m3")} kg/m³`}
          </p>
        </div>
        <TextField
          label="Source (optional)"
          maxLength={200}
          placeholder="Data sheet, certificate, weighed sample"
          value={fields.source_text}
          data-testid="material-form-source"
          onChange={(event) => set({ source_text: event.target.value })}
        />
      </div>
      <LookGrid
        kind="appearance"
        items={LOOK_ITEMS}
        current={isLookKey(fields.look) ? fields.look : null}
        disabled={false}
        busy={saving}
        autoFocus={false}
        onTry={(item) => onTryLook(item.key)}
        onPutBack={onPutBack}
        onEscape={onCancel}
        onPick={(item) => set({ look: item.key })}
        empty=""
      />
      <footer className="flex shrink-0 flex-col gap-1.5 border-t border-hairline px-3 py-2">
        {refused === null ? null : (
          <p role="alert" className="font-body text-xs text-flag">
            {refused}
          </p>
        )}
        {editing ? (
          <p className={NOTE}>
            A part made of it keeps what it has until you update that part.
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button onClick={onCancel} data-testid="material-form-cancel">
            Cancel
          </Button>
          <Button
            type="submit"
            variant="solid"
            disabled={saving}
            data-testid="material-form-save"
          >
            {editing ? "Save" : "Save and use"}
          </Button>
        </div>
      </footer>
    </form>
  );
}
