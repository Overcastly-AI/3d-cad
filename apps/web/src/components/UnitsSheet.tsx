/**
 * Settings > Units: how a new part or assembly shows its sizes. Each document
 * then has its own, set where it is open (`header/DocumentSettingsDialog.tsx`).
 */
import { LENGTH_UNITS, SelectField } from "@loft/design";

import {
  type Preferences,
  usePreferences,
  usePreferencesStore,
} from "../settings/preferences";
import { PreferencesFrame, SettingRow, SettingsGroup } from "./SettingsParts";
import { SizeDisplayFields } from "./SizeDisplayFields";

export const UNIT_KEYS: readonly (keyof Preferences)[] = [
  "new_document_unit",
  "new_document_size_display",
  "new_document_decimal_places",
  "new_document_fraction_denominator",
  "new_document_significant_digits",
];

export function UnitsSheet() {
  const prefs = usePreferences();
  const set = usePreferencesStore((state) => state.set);
  return (
    <PreferencesFrame title="Units" keys={UNIT_KEYS}>
      <SettingsGroup title="New documents">
        <SettingRow
          note="New parts and assemblies are made in this unit. Documents you already have keep their own: open one and click the unit at the end of the view bar."
          control={
            <SelectField
              label="Length unit"
              // Full control-column width, like every other row: the sheet's
              // controls share one left edge AND one right edge, so the eye
              // reads a column of instruments rather than ragged form cells.
              value={prefs.new_document_unit}
              data-testid="settings-new-document-unit"
              options={LENGTH_UNITS.map((unit) => ({
                value: unit,
                label: unit,
              }))}
              onChange={(event) => {
                const next = LENGTH_UNITS.find(
                  (unit) => unit === event.currentTarget.value,
                );
                if (next !== undefined) set("new_document_unit", next);
              }}
            />
          }
        />
        <SettingRow
          note="How new documents write sizes. A document's own settings change it at any time; the sizes themselves are kept in full."
          control={
            <div className="flex flex-col gap-3">
              <SizeDisplayFields
                unit={prefs.new_document_unit}
                testId="settings-new-document"
                fields={{
                  size_display: {
                    value: prefs.new_document_size_display,
                    choose: (value) => set("new_document_size_display", value),
                  },
                  decimal_places: {
                    value: prefs.new_document_decimal_places,
                    choose: (value) =>
                      set("new_document_decimal_places", value),
                  },
                  fraction_denominator: {
                    value: prefs.new_document_fraction_denominator,
                    choose: (value) =>
                      set("new_document_fraction_denominator", value),
                  },
                  significant_digits: {
                    value: prefs.new_document_significant_digits,
                    choose: (value) =>
                      set("new_document_significant_digits", value),
                  },
                }}
              />
            </div>
          }
        />
      </SettingsGroup>
    </PreferencesFrame>
  );
}
