/**
 * The one Export button. What it says before a click, what a click writes, and
 * what it says when the write fails.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ExportRefusedError } from "../../api/exportPart";
import { useExportRequestStore } from "../../features/exportAction";
import {
  LAST_EXPORT_KEY,
  readLastExports,
  useLastExport,
} from "../../features/lastExport";
import { ModelExportMenu, type ModelExportMenuProps } from "./ExportMenu";

const downloadBlob = vi.hoisted(() => vi.fn());

vi.mock("../../api/exportPart", async () => {
  const actual = await vi.importActual<typeof import("../../api/exportPart")>(
    "../../api/exportPart",
  );
  return { ...actual, downloadBlob };
});

const exporterFor = (filename: string) =>
  vi.fn(async (format: string) => ({
    blob: new Blob(["ISO-10303-21;"]),
    filename: `${filename}.${format}`,
  }));

function renderMenu(props: Partial<ModelExportMenuProps> = {}) {
  return render(
    <ModelExportMenu
      testIdPrefix="x-export"
      exporter={exporterFor("bracket")}
      {...props}
    />,
  );
}

const button = () => screen.getByTestId("x-export-button");
function pick(format: string) {
  if (button().getAttribute("aria-expanded") !== "true") {
    fireEvent.click(button());
  }
  fireEvent.click(screen.getByTestId(`x-export-${format}`));
}

beforeEach(() => {
  downloadBlob.mockReset();
  localStorage.clear();
  useLastExport.setState({ last: {} });
  useExportRequestStore.setState({ format: null });
});

describe("the Export menu", () => {
  it("offers the four formats, each with what it is for", () => {
    renderMenu();
    expect(button()).toHaveAccessibleName("Export");
    fireEvent.click(button());
    expect(
      screen
        .getAllByRole("menuitem")
        .map((row) => row.getAttribute("aria-label")),
    ).toEqual(["STEP", "STL", "3MF", "GLB"]);
    expect(screen.getByTestId("x-export-3mf")).toHaveAccessibleDescription(
      "3D printing, keeps the units",
    );
  });

  it("writes the caller's file and closes", async () => {
    renderMenu();
    pick("step");
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    expect(downloadBlob.mock.calls[0]?.[1]).toBe("bracket.step");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("remembers the last format, and opens on it", async () => {
    renderMenu();
    pick("3mf");
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    fireEvent.click(button());
    expect(screen.getByTestId("x-export-3mf")).toHaveFocus();
    expect(screen.getByTestId("x-export-3mf")).toHaveTextContent("Last used");
    expect(readLastExports()).toEqual({ model: "3mf" });
    localStorage.setItem(LAST_EXPORT_KEY, "not json");
    expect(readLastExports()).toEqual({});
  });

  it("a blocked menu opens, says why once, and writes nothing", () => {
    const exporter = exporterFor("bracket");
    renderMenu({ exporter, blockedReason: "No body" });
    expect(button()).toBeEnabled();
    expect(button()).toHaveAccessibleDescription("No body");
    pick("step");
    expect(screen.getByTestId("x-export-step")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByRole("menu")).toHaveAccessibleDescription("No body");
    expect(exporter).not.toHaveBeenCalled();
  });

  it("says Export partial on the button, and what is missing in the menu", () => {
    renderMenu({
      partial: true,
      statusLabel: "Partial",
      notice: { text: "The file leaves out Fillet1.", tone: "flag" },
    });
    expect(button()).toHaveTextContent("Export partial");
    fireEvent.click(button());
    expect(screen.getByTestId("x-export-notice")).toHaveTextContent(
      "The file leaves out Fillet1.",
    );
  });

  it("keeps a warning on the button when the file is whole", () => {
    renderMenu({ statusLabel: "Check 1 pattern" });
    expect(button()).toHaveTextContent("Export · Check 1 pattern");
  });

  it("runs an export asked for by the search", async () => {
    renderMenu();
    useExportRequestStore.getState().ask("glb");
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    expect(downloadBlob.mock.calls[0]?.[1]).toBe("bracket.glb");
  });
});

describe("a refused export", () => {
  const refusing = (code: string | null) =>
    vi.fn(async () => {
      throw new ExportRefusedError("rejected", code);
    });

  it("names the format and the way out (MESH-TOO-DENSE-COPY-1)", async () => {
    renderMenu({ exporter: refusing("export_mesh_too_dense") });
    pick("3mf");
    const said = await screen.findByTestId("x-export-error");
    expect(said).toHaveAttribute("role", "alert");
    expect(said).toHaveTextContent(
      "This twisted body is too dense to write as 3MF in reasonable time. " +
        "Export STL or STEP instead, or reduce the twist.",
    );
    expect(said).not.toHaveTextContent(/gateway/);
    expect(screen.getByTestId("x-export-status")).toHaveTextContent("Failed");
    // A format that failed is not the one to repeat.
    expect(useLastExport.getState().last.model).toBeUndefined();
  });

  it("keeps the generic line for a failure it cannot explain, until dismissed", async () => {
    renderMenu({ exporter: refusing(null) });
    pick("step");
    expect(await screen.findByTestId("x-export-error")).toHaveTextContent(
      "Export failed — the STEP file could not be written. Check that the " +
        "gateway is running, then try again.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByTestId("x-export-error")).toBeNull();
  });
});

describe("a partial assembly asks once before it writes (QA 2026-10-10)", () => {
  const confirmReason = "1 joint unresolved.";

  it("arms a confirm instead of writing, then writes on confirm", async () => {
    const exporter = exporterFor("hinge-partial");
    renderMenu({ exporter, confirmReason });
    pick("step");
    expect(exporter).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "STEP would be partial. 1 joint unresolved.",
    );
    const go = screen.getByRole("button", {
      name: "Export anyway — parts at their last solved or initial positions",
    });
    expect(go).toHaveFocus();
    fireEvent.click(go);
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    expect(exporter).toHaveBeenCalledWith("step");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("Cancel and Escape write nothing", () => {
    const exporter = exporterFor("hinge");
    renderMenu({ exporter, confirmReason });
    pick("stl");
    fireEvent.click(screen.getByTestId("x-export-confirm-cancel"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    pick("3mf");
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(exporter).not.toHaveBeenCalled();
  });
});
