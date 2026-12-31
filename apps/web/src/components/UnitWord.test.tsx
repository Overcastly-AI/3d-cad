import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { DEFAULT_DOCUMENT_SETTINGS } from "../lib/useDocumentSettings";
import { usePreferencesStore } from "../settings/preferences";
import { DocumentUnitProvider } from "../units/documentUnit";
import { DocumentSettings } from "./header/DocumentSettingsDialog";
import { UnitWord } from "./UnitWord";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    children,
    onClick,
  }: {
    to: string;
    children: ReactNode;
    onClick: () => void;
  }) => (
    <a
      href={to}
      onClick={(event) => {
        event.preventDefault();
        onClick();
      }}
    >
      {children}
    </a>
  ),
}));

const setting = <T,>(value: T) => ({
  value,
  busy: false,
  error: null,
  choose: vi.fn<(value: T) => void>(),
});
const settings = {
  length: setting(DEFAULT_DOCUMENT_SETTINGS.length_unit),
  mass: setting(DEFAULT_DOCUMENT_SETTINGS.mass_unit),
  sizes: {
    size_display: setting(DEFAULT_DOCUMENT_SETTINGS.size_display),
    decimal_places: setting(DEFAULT_DOCUMENT_SETTINGS.decimal_places),
    fraction_denominator: setting(
      DEFAULT_DOCUMENT_SETTINGS.fraction_denominator,
    ),
    significant_digits: setting(DEFAULT_DOCUMENT_SETTINGS.significant_digits),
  },
};

it("is not there without a document", () => {
  const { container } = render(<UnitWord />);
  expect(container).toBeEmptyDOMElement();
});

it("says the document's unit, opens its settings and leads to yours", () => {
  act(() => usePreferencesStore.getState().set("new_document_unit", "cm"));
  render(
    <DocumentUnitProvider unit="in">
      <DocumentSettings documentName="Bracket" settings={settings} />
      <UnitWord />
    </DocumentUnitProvider>,
  );
  const word = screen.getByRole("button", { name: "Units: in" });
  expect(screen.queryByRole("dialog")).toBeNull();
  word.focus();
  fireEvent.click(word);
  expect(screen.getByLabelText("Length unit")).toHaveFocus();

  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(word).toHaveFocus();

  fireEvent.click(word);
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "New documents start in cm.",
  );
  const link = screen.getByRole("link", { name: "Change that in Settings" });
  expect(link).toHaveAttribute("href", "/settings/units");
  fireEvent.click(link);
  expect(screen.queryByRole("dialog")).toBeNull();
});
