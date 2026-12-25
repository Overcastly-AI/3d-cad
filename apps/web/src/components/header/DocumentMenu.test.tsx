/** The menu on the document's name, and its rename field. */
import { act, fireEvent, render, screen } from "@testing-library/react";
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
  it("applies a unit as it is chosen, and Escape closes it", () => {
    const onUnit = vi.fn();
    const onClose = vi.fn();
    render(
      <DocumentSettingsDialog
        documentName="Bracket"
        unit={{ value: "mm", busy: false, error: "Not saved.", choose: onUnit }}
        onClose={onClose}
      />,
    );
    const select = screen.getByLabelText("Length unit");
    expect(select).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("Not saved.");
    fireEvent.change(select, { target: { value: "in" } });
    expect(onUnit).toHaveBeenCalledWith("in");
    fireEvent.keyDown(select, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
