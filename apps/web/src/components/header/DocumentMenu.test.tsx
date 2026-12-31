/** The menu on the document's name, and its rename field. */
import type {
  DecimalPlaces,
  FractionDenominator,
  SizeDisplay,
  LengthUnit,
  MassUnitChoice,
} from "@loft/design";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { DocumentMenu } from "./DocumentMenu";
import { DocumentSettingsDialog } from "./DocumentSettingsDialog";

function open(onRename = vi.fn(async () => {})) {
  render(
    <DocumentMenu name="Bracket" testId="part-name" onRename={onRename} />,
  );
  fireEvent.click(screen.getByRole("button", { name: /^Bracket/ }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
  return { field: screen.getByLabelText("Document name"), onRename };
}

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
}));

describe("DocumentMenu", () => {
  it("renames in place on Enter, and trims", async () => {
    const { field, onRename } = open();
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: "  Mount " } });
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(onRename).toHaveBeenCalledExactlyOnceWith("Mount");
    expect(screen.queryByLabelText("Document name")).toBeNull();
  });

  it("Escape keeps the old name", () => {
    const { field, onRename } = open();
    fireEvent.change(field, { target: { value: "Mount" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.getByTestId("part-name")).toHaveTextContent("Bracket");
    expect(onRename).not.toHaveBeenCalled();
  });

  it("keeps the field open on a refusal, with the reason", async () => {
    const { field } = open(
      vi.fn(async () => {
        throw new Error('A part named "Mount" already exists.');
      }),
    );
    fireEvent.change(field, { target: { value: "Mount" } });
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(screen.getByRole("alert")).toHaveTextContent("already exists");
    expect(field).toHaveValue("Mount");
  });

  it("asks for a name rather than saving an empty one", () => {
    const { field, onRename } = open();
    fireEvent.change(field, { target: { value: " " } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(screen.getByRole("alert")).toHaveTextContent("Type a name.");
    expect(onRename).not.toHaveBeenCalled();
  });
});

describe("DocumentSettingsDialog", () => {
  it("applies each choice as it is made, and Escape closes it", () => {
    const setting = <T,>(value: T, error: string | null = null) => ({
      value,
      busy: false,
      error,
      choose: vi.fn<(value: T) => void>(),
    });
    const settings = {
      length: setting<LengthUnit>("mm", "Not saved."),
      mass: setting<MassUnitChoice>("auto"),
      sizes: {
        size_display: setting<SizeDisplay>("decimals"),
        decimal_places: setting<DecimalPlaces>("auto"),
        fraction_denominator: setting<FractionDenominator>(16),
        significant_digits: setting(4),
      },
    };
    const onClose = vi.fn();
    render(
      <DocumentSettingsDialog
        documentName="Bracket"
        settings={settings}
        onClose={onClose}
      />,
    );
    const select = screen.getByLabelText("Length unit");
    expect(select).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("Not saved.");
    fireEvent.change(select, { target: { value: "in" } });
    expect(settings.length.choose).toHaveBeenCalledWith("in");
    const pick = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    pick("Mass unit", "oz");
    expect(settings.mass.choose).toHaveBeenCalledWith("oz");
    pick("Decimal places", "3");
    pick("Decimal places", "0");
    expect(settings.sizes.decimal_places.choose.mock.calls).toEqual([[3], [0]]);
    fireEvent.keyDown(select, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("offers fractions in an inch document only, and keeps the choice", () => {
    const setting = <T,>(value: T) => ({
      value,
      busy: false,
      error: null,
      choose: vi.fn<(value: T) => void>(),
    });
    const settings = (unit: LengthUnit) => ({
      length: setting(unit),
      mass: setting<MassUnitChoice>("auto"),
      sizes: {
        size_display: setting<SizeDisplay>("feet_fractions"),
        decimal_places: setting<DecimalPlaces>(3),
        fraction_denominator: setting<FractionDenominator>(16),
        significant_digits: setting(4),
      },
    });
    const dialog = (unit: LengthUnit) => (
      <DocumentSettingsDialog
        documentName="Bracket"
        settings={settings(unit)}
        onClose={vi.fn()}
      />
    );
    const { rerender } = render(dialog("in"));
    const display = screen.getByLabelText("Show sizes as");
    expect(display).toHaveValue("feet_fractions");
    expect(screen.getByLabelText("To the nearest")).toHaveValue("16");
    expect(screen.getByTestId("document-size-example")).toHaveTextContent(
      `63.46875 in is shown as ~5' 3 1/2"`,
    );
    rerender(dialog("mm"));
    expect(display).toHaveValue("decimals");
    expect(screen.queryByRole("option", { name: /Fractions/ })).toBeNull();
    expect(screen.getByLabelText("Decimal places")).toHaveValue("3");
    rerender(dialog("in"));
    expect(display).toHaveValue("feet_fractions");
  });
});
