/**
 * YOUR SETTINGS: kept on the account, in every document you open. A document's
 * own settings are saved with it and are set where it is open
 * (`header/DocumentSettingsDialog.tsx`).
 */
import { SegmentedControl } from "@loft/design";

import {
  type NavSensitivity,
  PREFERENCE_KEYS,
  usePreferences,
  usePreferencesStore,
} from "../settings/preferences";
import { PreferencesFrame, SettingRow, SettingsGroup } from "./SettingsParts";
import { UNIT_KEYS } from "./UnitsSheet";

const KEYS = PREFERENCE_KEYS.filter((key) => !UNIT_KEYS.includes(key));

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
  return (
    <PreferencesFrame title="Preferences" keys={KEYS}>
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
          note="Rest on a step of the timeline and the view shows the part before it, with what the step added in brass and what it cut in blue. On a touch screen, hold the step."
          control={
            <SegmentedControl
              label="Show the part before a step"
              value={prefs.show_step_shape ? "on" : "off"}
              onChange={(value) => set("show_step_shape", value === "on")}
              options={[
                {
                  value: "on",
                  label: "On",
                  "data-testid": "settings-step-shape-on",
                },
                {
                  value: "off",
                  label: "Off",
                  "data-testid": "settings-step-shape-off",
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
    </PreferencesFrame>
  );
}
