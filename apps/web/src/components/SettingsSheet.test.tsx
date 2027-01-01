/**
 * The settings sheet (#58).
 *
 * What can regress here is not the layout: it is whether a switch on the sheet
 * still REACHES the thing it claims to change, and whether the sheet only shows
 * switches that reach something. So these drive the real store the app uses and
 * assert the stored value, plus the one structural rule — no row for a setting
 * nothing honours.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import {
  DEFAULT_PREFERENCES,
  usePreferencesStore,
} from "../settings/preferences";
import { newDocumentSettings } from "../settings/newDocument";
import { SettingsSheet } from "./SettingsSheet";
import { UnitsSheet } from "./UnitsSheet";

describe("SettingsSheet", () => {
  beforeEach(() => {
    usePreferencesStore.getState().reset();
  });

  it("stores the unit that new documents will be created in", () => {
    render(<UnitsSheet />);
    fireEvent.change(screen.getByTestId("settings-new-document-unit"), {
      target: { value: "in" },
    });
    expect(usePreferencesStore.getState().new_document_unit).toBe("in");
  });

  it("stores how new documents show sizes, and stamps it on one", () => {
    render(<UnitsSheet />);
    const pick = (testId: string, value: string) =>
      fireEvent.change(screen.getByTestId(testId), { target: { value } });
    pick("settings-new-document-unit", "in");
    pick("settings-new-document-size-display-select", "fractions");
    pick("settings-new-document-fraction-select", "32");
    expect(newDocumentSettings(usePreferencesStore.getState())).toEqual({
      length_unit: "in",
      size_display: "fractions",
      decimal_places: "auto",
      fraction_denominator: 32,
      significant_digits: 4,
    });
  });

  it("flips the scroll direction — the row CAD muscle memory needs", () => {
    render(<SettingsSheet />);
    expect(usePreferencesStore.getState().invert_zoom).toBe(false);
    fireEvent.click(screen.getByTestId("settings-zoom-inverted"));
    expect(usePreferencesStore.getState().invert_zoom).toBe(true);
    expect(screen.getByTestId("settings-zoom-inverted")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(screen.getByTestId("settings-zoom-standard"));
    expect(usePreferencesStore.getState().invert_zoom).toBe(false);
  });

  it("sets each navigation sensitivity on its own axis", () => {
    render(<SettingsSheet />);
    fireEvent.click(screen.getByTestId("settings-orbit-slow"));
    fireEvent.click(screen.getByTestId("settings-pan-fast"));
    const state = usePreferencesStore.getState();
    expect(state.orbit_speed).toBe("slow");
    expect(state.pan_speed).toBe("fast");
    // ...and does not smear across the others.
    expect(state.zoom_speed).toBe("standard");
  });

  it("offers RESTORE DEFAULTS only when something is off default", () => {
    render(<SettingsSheet />);
    const reset = screen.getByTestId("settings-reset");
    expect(reset).toBeDisabled();
    fireEvent.click(screen.getByTestId("settings-orbit-fast"));
    expect(reset).toBeEnabled();
    fireEvent.click(reset);
    expect(usePreferencesStore.getState().orbit_speed).toBe(
      DEFAULT_PREFERENCES.orbit_speed,
    );
    expect(screen.getByTestId("settings-reset")).toBeDisabled();
  });

  it("restores one page and leaves the other as it is", () => {
    usePreferencesStore.getState().set("orbit_speed", "fast");
    usePreferencesStore.getState().set("new_document_unit", "in");
    const { unmount } = render(<UnitsSheet />);
    fireEvent.click(screen.getByTestId("settings-reset"));
    expect(usePreferencesStore.getState().new_document_unit).toBe("mm");
    expect(usePreferencesStore.getState().orbit_speed).toBe("fast");
    unmount();
    usePreferencesStore.getState().set("new_document_unit", "in");
    render(<SettingsSheet />);
    fireEvent.click(screen.getByTestId("settings-reset"));
    expect(usePreferencesStore.getState().orbit_speed).toBe("standard");
    expect(usePreferencesStore.getState().new_document_unit).toBe("in");
  });

  it("says whose settings these are and where they live", () => {
    render(<SettingsSheet />);
    expect(screen.getByTestId("settings-scope")).toHaveTextContent(
      /Yours, in every document · saved to your account/,
    );
  });

  it("hides the timeline", () => {
    render(<SettingsSheet />);
    fireEvent.click(screen.getByTestId("settings-timeline-hidden"));
    expect(usePreferencesStore.getState().show_timeline).toBe(false);
  });

  it("keeps the part before a step out of the view", () => {
    render(<SettingsSheet />);
    fireEvent.click(screen.getByTestId("settings-step-shape-off"));
    expect(usePreferencesStore.getState().show_step_shape).toBe(false);
  });

  it("lists every component by itself", () => {
    render(<SettingsSheet />);
    fireEvent.click(screen.getByTestId("settings-grouping-off"));
    expect(usePreferencesStore.getState().group_components).toBe(false);
  });

  it("says when a change is not on the account", () => {
    render(<SettingsSheet />);
    expect(screen.queryByTestId("settings-error")).toBeNull();
    act(() => usePreferencesStore.getState().failed("Not yet."));
    expect(screen.getByRole("alert")).toHaveTextContent("Not yet.");
  });

  it("shows no row for a setting nothing in this build honours", () => {
    // The defect class this sheet must not join: a preferences page whose rows
    // are decorations. If one of these ships, it ships with the property behind
    // it — and this assertion is what makes that deliberate.
    const { container } = render(<SettingsSheet />);
    const text = container.textContent ?? "";
    for (const absent of [
      "Angular unit",
      "Display precision",
      "Grid snap",
      "Default material",
    ]) {
      expect(text).not.toContain(absent);
    }
  });
});
