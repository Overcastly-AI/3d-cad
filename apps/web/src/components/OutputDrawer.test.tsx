/**
 * The one Output button and its drawer. What they say before a click, what a click writes, and
 * what it says when the write fails.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ExportRefusedError } from "../api/exportPart";
import { useExportRequestStore } from "../features/exportAction";
import {
  LAST_EXPORT_KEY,
  readLastExports,
  useLastExport,
} from "../features/lastExport";
import {
  closeOutput,
  openOutput,
  renderView,
  useOutput,
  useOutputHold,
} from "../features/output";
import { useRenderOpen } from "../viewport/render/renderOpen";
import { ModelOutput, type ModelOutputProps, OutputDock } from "./OutputDrawer";

const downloadBlob = vi.hoisted(() => vi.fn());

vi.mock("../api/exportPart", async () => {
  const actual =
    await vi.importActual<typeof import("../api/exportPart")>(
      "../api/exportPart",
    );
  return { ...actual, downloadBlob };
});

const exporterFor = (filename: string) =>
  vi.fn(async (format: string) => ({
    blob: new Blob(["ISO-10303-21;"]),
    filename: `${filename}.${format}`,
  }));

function renderOutput(props: Partial<ModelOutputProps> = {}) {
  return render(
    <>
      <ModelOutput
        testIdPrefix="x-export"
        exporter={exporterFor("bracket")}
        {...props}
      />
      <OutputDock />
    </>,
  );
}

const drawer = () => screen.queryByTestId("output-drawer");
const main = () => screen.getByTestId("x-export-again");
const chord = (over: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, {
    key: "e",
    ctrlKey: true,
    ...over,
  });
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
  useOutput.setState({ open: false, focus: null, holds: [], refused: null });
});

describe("the Output drawer", () => {
  it("offers the four formats, each with what it is for", () => {
    renderOutput();
    expect(button()).toHaveAccessibleName("Output");
    expect(button()).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button());
    expect(button()).toHaveAttribute("aria-expanded", "true");
    expect(
      within(screen.getByRole("list"))
        .getAllByRole("button")
        .map((row) => row.getAttribute("aria-label")),
    ).toEqual(["STEP", "STL", "3MF", "GLB"]);
    expect(screen.getByTestId("x-export-3mf")).toHaveAttribute(
      "aria-description",
      "3D printing, keeps the units",
    );
  });

  it("writes the caller's file, and stays", async () => {
    renderOutput();
    pick("step");
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    expect(downloadBlob.mock.calls[0]?.[1]).toBe("bracket.step");
    expect(drawer()).toBeInTheDocument();
  });

  it("repeats the last format by Ctrl+E and Enter", async () => {
    renderOutput();
    chord();
    expect(main()).toHaveFocus();
    expect(main()).toHaveTextContent("Export STEP");
    expect(main()).not.toHaveTextContent("again");
    pick("3mf");
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    expect(main()).toHaveTextContent("Export 3MF again");
    expect(readLastExports()).toEqual({ model: "3mf" });
    fireEvent.click(main());
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(2));
    expect(downloadBlob.mock.calls[1]?.[1]).toBe("bracket.3mf");
    localStorage.setItem(LAST_EXPORT_KEY, "not json");
    expect(readLastExports()).toEqual({});
  });

  it("closes by Ctrl+E, Escape or its cross, and the focus goes back", () => {
    renderOutput();
    chord();
    chord();
    expect(drawer()).toBeNull();
    expect(button()).toHaveFocus();
    chord();
    fireEvent.keyDown(main(), { key: "Escape" });
    expect(drawer()).toBeNull();
    fireEvent.click(button());
    fireEvent.click(screen.getByRole("button", { name: "Close Output" }));
    expect(drawer()).toBeNull();
    expect(button()).toHaveFocus();
  });

  it("gives way to a tool, and says why it stays closed until it is done", () => {
    function Tool({ reason }: { reason: string | null }) {
      useOutputHold(reason);
      return <OutputDock />;
    }
    const page = (reason: string | null) => (
      <>
        <ModelOutput
          testIdPrefix="x-export"
          exporter={exporterFor("bracket")}
          render
        />
        <Tool reason={reason} />
      </>
    );
    const said = () => screen.queryByTestId("x-export-held");
    const { rerender } = render(page(null));
    chord();
    rerender(page("Finish Hole first"));
    expect(drawer()).toBeNull();
    expect(said()).toBeNull();
    // The keys are the tool's now, not the button's.
    expect(button()).not.toHaveFocus();
    expect(chord()).toBe(false);
    expect(drawer()).toBeNull();
    expect(said()).toHaveTextContent("Finish Hole first");
    // Pressed, it leaves the focus with the tool.
    expect(fireEvent.mouseDown(button())).toBe(false);
    fireEvent.click(button());
    act(() => renderView());
    // From the search, which does not go through the drawer.
    act(() => useExportRequestStore.getState().ask("step"));
    expect(downloadBlob).not.toHaveBeenCalled();
    expect(button()).toHaveAttribute("aria-busy", "false");
    expect(drawer()).toBeNull();
    expect(useRenderOpen.getState().open).toBe(false);
    rerender(page(null));
    expect(said()).toBeNull();
    chord();
    expect(drawer()).toBeInTheDocument();
  });

  it("says that an export failed once the tool opened since is done", async () => {
    let fail: (error: Error) => void = () => {};
    const exporter = () =>
      new Promise<never>((_, reject) => {
        fail = reject;
      });
    function Tool({ open }: { open: boolean }) {
      useOutputHold(open ? "Finish Hole first" : null);
      return <OutputDock />;
    }
    const page = (open: boolean) => (
      <>
        <ModelOutput testIdPrefix="x-export" exporter={exporter} />
        <Tool open={open} />
      </>
    );
    const { rerender } = render(page(false));
    pick("step");
    rerender(page(true));
    await act(async () => fail(new Error("down")));
    expect(drawer()).toBeNull();
    expect(button()).toHaveTextContent("failed");
    rerender(page(false));
    expect(screen.getByRole("alert")).toHaveTextContent("Export failed");
  });

  it("writes one file at a time, and one for a double-click", async () => {
    const exporter = exporterFor("bracket");
    renderOutput({ exporter });
    fireEvent.click(button());
    // In one batch, as presses that come before the button is held.
    act(() => {
      screen.getByTestId("x-export-stl").click();
      main().click();
    });
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId("x-export-stl"), { detail: 2 });
    await act(async () => {});
    expect(exporter).toHaveBeenCalledTimes(1);
    fireEvent.click(main());
    await waitFor(() => expect(exporter).toHaveBeenCalledTimes(2));
  });

  it("takes Ctrl+E from the browser, and no other chord", () => {
    renderOutput();
    expect(chord({ shiftKey: true })).toBe(true);
    expect(chord({ ctrlKey: false })).toBe(true);
    expect(drawer()).toBeNull();
    expect(chord()).toBe(false);
    expect(drawer()).toBeInTheDocument();
  });

  it("has Render where there is a view to make a picture of", () => {
    renderOutput();
    fireEvent.click(button());
    expect(screen.queryByRole("region", { name: "Render" })).toBeNull();
    cleanup();
    renderOutput({ render: true });
    act(() => openOutput("render"));
    expect(screen.getByTestId("render-open")).toHaveFocus();
    act(() => useRenderOpen.setState({ open: true }));
    act(closeOutput);
    expect(useRenderOpen.getState().open).toBe(false);
  });

  it("a blocked drawer opens, says why once, and writes nothing", () => {
    const exporter = exporterFor("bracket");
    renderOutput({ exporter, blockedReason: "No body" });
    expect(button()).toBeEnabled();
    expect(button()).toHaveAccessibleDescription("No body");
    pick("step");
    expect(screen.getByTestId("x-export-step")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(main()).toHaveAccessibleDescription("No body");
    fireEvent.click(main());
    expect(exporter).not.toHaveBeenCalled();
  });

  it("says partial on the button, and what is missing in the drawer", () => {
    renderOutput({
      partial: true,
      statusLabel: "Partial",
      notice: { text: "The file leaves out Fillet1.", tone: "flag" },
    });
    expect(button()).toHaveTextContent("Output partial");
    fireEvent.click(button());
    expect(screen.getByTestId("x-export-notice")).toHaveTextContent(
      "The file leaves out Fillet1.",
    );
  });

  it("offers the way out beside what is missing", () => {
    const run = vi.fn();
    renderOutput({
      partial: true,
      notice: { text: "2 features left out.", tone: "quiet" },
      noticeAction: { label: "Roll to end", run },
    });
    fireEvent.click(button());
    fireEvent.click(screen.getByRole("button", { name: "Roll to end" }));
    expect(run).toHaveBeenCalledOnce();
  });

  it("keeps a warning on the button when the file is whole", () => {
    renderOutput({ statusLabel: "Check 1 pattern" });
    expect(button()).toHaveTextContent("Output Check 1 pattern");
  });

  it("runs an export asked for by the search", async () => {
    renderOutput();
    useExportRequestStore.getState().ask("glb");
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    expect(downloadBlob.mock.calls[0]?.[1]).toBe("bracket.glb");
    expect(drawer()).toBeNull();
  });
});

describe("a refused export", () => {
  const refusing = (code: string | null) =>
    vi.fn(async () => {
      throw new ExportRefusedError("rejected", code);
    });

  it("names the format and the way out (MESH-TOO-DENSE-COPY-1)", async () => {
    renderOutput({ exporter: refusing("export_mesh_too_dense") });
    pick("3mf");
    const said = await screen.findByTestId("x-export-error");
    expect(said).toHaveAttribute("role", "alert");
    expect(said).toHaveTextContent(
      "This twisted body is too dense to write as 3MF in reasonable time. " +
        "Export STL or STEP instead, or reduce the twist.",
    );
    expect(said).not.toHaveTextContent(/gateway/);
    expect(screen.getByTestId("x-export-status")).toHaveTextContent("Failed");
    expect(button()).toHaveTextContent("Output failed");
    // A format that failed is not the one to repeat.
    expect(useLastExport.getState().last.model).toBeUndefined();
  });

  it("keeps the generic line for a failure it cannot explain, until dismissed", async () => {
    renderOutput({ exporter: refusing(null) });
    pick("step");
    expect(await screen.findByTestId("x-export-error")).toHaveTextContent(
      "Export failed — the STEP file could not be written. Check that the " +
        "gateway is running, then try again.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByTestId("x-export-error")).toBeNull();
  });
});

it("opens to say that an export asked for elsewhere failed", async () => {
  renderOutput({
    exporter: vi.fn(async () => {
      throw new ExportRefusedError("rejected", null);
    }),
  });
  act(() => useExportRequestStore.getState().ask("stl"));
  expect(await screen.findByTestId("x-export-error")).toHaveTextContent("STL");
  expect(document.body).toHaveFocus();
});

describe("a partial assembly asks once before it writes (QA 2026-10-10)", () => {
  const confirmReason = "1 joint unresolved.";

  it("arms a confirm instead of writing, then writes on confirm", async () => {
    const exporter = exporterFor("hinge-partial");
    renderOutput({ exporter, confirmReason });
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
    renderOutput({ exporter, confirmReason });
    pick("stl");
    fireEvent.click(screen.getByTestId("x-export-confirm-cancel"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    pick("3mf");
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(main()).toHaveFocus();
    // Closing the drawer is an answer too.
    pick("step");
    act(closeOutput);
    fireEvent.click(button());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(exporter).not.toHaveBeenCalled();
  });
});
