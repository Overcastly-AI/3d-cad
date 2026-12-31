/**
 * YOUR SETTINGS: kept on the account, in every document you open. A document's
 * own settings are saved with it and are set where it is open
 * (`header/DocumentSettingsDialog.tsx`).
 *
 * A ruled row per setting, the control on the left and what it changes beside
 * it. Every row is wired to something that reads it; a setting nothing honors
 * yet has none.
 */
import {
  Button,
  LENGTH_UNITS,
  Notice,
  SegmentedControl,
  SelectField,
} from "@loft/design";
import type { ReactNode } from "react";

import {
  DEFAULT_PREFERENCES,
  type NavSensitivity,
  type Preferences,
  usePreferences,
  usePreferencesStore,
} from "../settings/preferences";
import { SizeDisplayFields } from "./SizeDisplayFields";

/** The three named steps, once — every sensitivity row offers the same set. */
const SENSITIVITY_OPTIONS: readonly {
  value: NavSensitivity;
  label: string;
}[] = [
  { value: "slow", label: "Slow" },
  { value: "standard", label: "Standard" },
  { value: "fast", label: "Fast" },
];

function sensitivityOptions(id: string) {
  return SENSITIVITY_OPTIONS.map((option) => ({
    ...option,
    "data-testid": `${id}-${option.value}`,
  }));
}

export function SettingsSheet() {
  const prefs = usePreferences();
  const set = usePreferencesStore((state) => state.set);
  const reset = usePreferencesStore((state) => state.reset);
  const error = usePreferencesStore((state) => state.error);
  const changed = (
    Object.keys(DEFAULT_PREFERENCES) as (keyof Preferences)[]
  ).some((key) => prefs[key] !== DEFAULT_PREFERENCES[key]);

  return (
    <section
      className="flex min-h-0 min-w-0 grow flex-col self-stretch border border-hairline bg-anvil text-mist"
      data-testid="settings-sheet"
    >
      <header className="flex shrink-0 items-baseline gap-3 border-b border-hairline px-3 py-3">
        <h2 className="font-display text-2xs uppercase tracking-[0.2em] text-gauge">
          Preferences
        </h2>
        <span className="grow" />
        {/* Whose settings these are, and where they live. */}
        <span
          className="font-display text-2xs uppercase tracking-[0.14em] text-gauge"
          data-testid="settings-scope"
        >
          Yours, in every document · saved to your account
        </span>
      </header>
      {error === null ? null : (
        <Notice role="alert" label="Not saved" data-testid="settings-error">
          {error}
        </Notice>
      )}

      <SettingsGroup title="New documents">
        <SettingRow
          note="New parts and assemblies are made in this unit. Documents you already have keep their own."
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

      <SettingsGroup title="Viewport navigation">
        <SettingRow
          note="Which way the wheel or trackpad zooms. Invert it if your hands expect the other direction — every CAD tool picks a side, and this one is yours."
          control={
            <SegmentedControl
              label="Scroll to zoom"
              value={prefs.invert_zoom ? "inverted" : "standard"}
              onChange={(value) => set("invert_zoom", value === "inverted")}
              options={[
                {
                  value: "standard",
                  label: "Standard",
                  "data-testid": "settings-zoom-standard",
                },
                {
                  value: "inverted",
                  label: "Inverted",
                  "data-testid": "settings-zoom-inverted",
                },
              ]}
            />
          }
        />
        <SettingRow
          note="How far the model turns for a given drag of the left button."
          control={
            <SegmentedControl
              label="Orbit speed"
              value={prefs.orbit_speed}
              onChange={(value) => set("orbit_speed", value)}
              options={sensitivityOptions("settings-orbit")}
            />
          }
        />
        <SettingRow
          note="How far the model slides for a given drag of the right button (or a two-finger drag)."
          control={
            <SegmentedControl
              label="Pan speed"
              value={prefs.pan_speed}
              onChange={(value) => set("pan_speed", value)}
              options={sensitivityOptions("settings-pan")}
            />
          }
        />
        <SettingRow
          note="How much closer each notch of the wheel takes you."
          control={
            <SegmentedControl
              label="Zoom speed"
              value={prefs.zoom_speed}
              onChange={(value) => set("zoom_speed", value)}
              options={sensitivityOptions("settings-zoom-sensitivity")}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Display">
        <SettingRow
          note="How a part or an assembly looks when you open it. The view bar changes it at any time."
          control={
            <SegmentedControl
              label="Open documents in"
              value={prefs.projection}
              onChange={(value) => set("projection", value)}
              options={[
                {
                  value: "perspective",
                  label: "Perspective",
                  "data-testid": "settings-projection-perspective",
                },
                {
                  value: "orthographic",
                  label: "Orthographic",
                  "data-testid": "settings-projection-orthographic",
                },
              ]}
            />
          }
        />
        <SettingRow
          note="Realistic draws each body as what it is made of. Shaded is plain gray with your colors on it. Automatic is realistic, unless this computer draws too slowly for it."
          control={
            <SegmentedControl
              label="Display style"
              value={prefs.display_style}
              onChange={(value) => set("display_style", value)}
              options={[
                {
                  value: "auto",
                  label: "Automatic",
                  "data-testid": "settings-display-auto",
                },
                {
                  value: "realistic",
                  label: "Realistic",
                  "data-testid": "settings-display-realistic",
                },
                {
                  value: "shaded",
                  label: "Shaded",
                  "data-testid": "settings-display-shaded",
                },
              ]}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Workspace">
        <SettingRow
          note="A part's features in the order they are built, along the bottom. While it is hidden, roll back from a feature's right-click menu in the tree."
          control={
            <SegmentedControl
              label="Timeline"
              value={prefs.show_timeline ? "shown" : "hidden"}
              onChange={(value) => set("show_timeline", value === "shown")}
              options={[
                {
                  value: "shown",
                  label: "Shown",
                  "data-testid": "settings-timeline-shown",
                },
                {
                  value: "hidden",
                  label: "Hidden",
                  "data-testid": "settings-timeline-hidden",
                },
              ]}
            />
          }
        />
        <SettingRow
          note="Copies of one part share a row in the assembly's tree, with how many there are. Off, every component has a row of its own."
          control={
            <SegmentedControl
              label="Group identical components"
              value={prefs.group_components ? "on" : "off"}
              onChange={(value) => set("group_components", value === "on")}
              options={[
                {
                  value: "on",
                  label: "On",
                  "data-testid": "settings-grouping-on",
                },
                {
                  value: "off",
                  label: "Off",
                  "data-testid": "settings-grouping-off",
                },
              ]}
            />
          }
        />
      </SettingsGroup>

      <div className="flex shrink-0 items-center gap-3 border-b border-hairline px-3 py-3">
        <Button
          onClick={reset}
          disabled={!changed}
          data-testid="settings-reset"
          title={
            changed
              ? undefined
              : "Everything on this sheet is already at its default."
          }
        >
          Restore defaults
        </Button>
        <span className="font-body text-xs text-gauge">
          {changed
            ? "Puts every preference on this sheet back to how it shipped."
            : "Every preference is as it shipped."}
        </span>
      </div>

      <RuledRemainder />
    </section>
  );
}

/** A titled block of settings — the sheet's one structural division. */
function SettingsGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="shrink-0 border-b border-hairline">
      <h3 className="border-b border-hairline bg-carbide px-3 py-1.5 font-display text-2xs uppercase tracking-[0.16em] text-gauge">
        {title}
      </h3>
      {children}
    </div>
  );
}

/**
 * One ruled line of the sheet: the control (a labeled title-block cell) and,
 * beside it, what changing it does. The note is the row's reason for existing —
 * a preference nobody can predict the effect of is a switch in the dark.
 */
function SettingRow({ control, note }: { control: ReactNode; note: string }) {
  return (
    <div className="flex flex-col gap-2 border-b border-hairline/60 px-3 py-3 last:border-b-0 sm:flex-row sm:items-start sm:gap-5">
      <div className="w-full shrink-0 sm:w-[17rem]">{control}</div>
      <p className="max-w-prose font-body text-xs text-gauge sm:pt-5">{note}</p>
    </div>
  );
}

/**
 * The sheet's unfilled lines, ruled at the row rhythm and running to the bottom
 * of the frame — the register's device, for the same reason: a sheet that stops
 * halfway down reads as a card on a web page. Ground, not a control.
 */
function RuledRemainder() {
  return (
    <div
      className="relative grow overflow-hidden"
      aria-hidden="true"
      data-testid="settings-ruled-remainder"
    >
      <div className="absolute inset-x-0 top-0">
        {Array.from({ length: 16 }, (_, index) => (
          <div key={index} className="h-10 border-b border-hairline/40" />
        ))}
      </div>
    </div>
  );
}
