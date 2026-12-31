/**
 * Export of a part: where a wrong label becomes a wrong FILE
 * (AUDIT-ENGINEERING J2). A body that built always exports, and a prefix says
 * so on the button, in the drawer and in the file name; a tree with nothing
 * built is refused, with what to fix (EXPORT-3).
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  brokenBeforeAnyBody,
  brokenFillet,
  cleanCube,
  rolledBack,
  sketchOnly,
} from "../../test/partBuildFixture";
import type { PartBuild } from "../../features/partBuild";
import { partExportBinding } from "../../features/partExport";
import { OutputDock } from "../OutputDrawer";
import { PartOutput } from "./PartOutput";

const exportPartTree = vi.hoisted(() => vi.fn());
const downloadBlob = vi.hoisted(() => vi.fn());

vi.mock("../../api/exportPart", async () => {
  // The filename marker itself stays REAL — it is the thing under test here.
  const actual = await vi.importActual<typeof import("../../api/exportPart")>(
    "../../api/exportPart",
  );
  return { ...actual, exportPartTree, downloadBlob };
});

beforeEach(() => {
  exportPartTree.mockReset();
  downloadBlob.mockReset();
  exportPartTree.mockResolvedValue({
    blob: new Blob(["ISO-10303-21;"]),
    filename: "part-4f2c.step",
  });
});

/** Render with the drawer open, as a user reads it. */
function renderPart(build: PartBuild, lock: string | null = null) {
  render(
    <>
      <PartOutput partExport={partExportBinding("p1", build)} lock={lock} />
      <OutputDock />
    </>,
  );
  fireEvent.click(screen.getByTestId("part-export-button"));
}

describe("PartOutput", () => {
  it("holds while a command is open, and says which", () => {
    renderPart(cleanCube(), "Finish Fillet first");
    expect(screen.getByTestId("part-export-notice")).toHaveTextContent(
      "Finish Fillet first",
    );
    fireEvent.click(screen.getByTestId("part-export-step"));
    expect(exportPartTree).not.toHaveBeenCalled();
  });

  it("writes the server's own filename for a whole, current body", async () => {
    renderPart(cleanCube());
    expect(screen.getByTestId("part-export-status")).toHaveTextContent("Ready");
    expect(screen.getByTestId("part-export-controls")).toHaveAttribute(
      "data-export-state",
      "ready",
    );

    fireEvent.click(screen.getByTestId("part-export-step"));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    expect(downloadBlob.mock.calls[0]?.[1]).toBe("part-4f2c.step");
  });

  it("writes the last good body of a BROKEN tree, named partial (EXPORT-3)", async () => {
    renderPart(brokenFillet());
    expect(screen.getByTestId("part-export-controls")).toHaveAttribute(
      "data-export-state",
      "feature-error",
    );
    // The word, and the sentence that makes it actionable — what is
    // missing by NAME, so a user about to send this to a machinist knows what
    // they are sending.
    expect(screen.getByTestId("part-export-status")).toHaveTextContent(
      "Partial",
    );
    expect(screen.getByTestId("part-export-notice")).toHaveTextContent(
      "The file leaves out Fillet1, which failed. Its name will say partial.",
    );

    fireEvent.click(screen.getByTestId("part-export-step"));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    // The claim rides the FILE, not only the screen it was explained on.
    expect(downloadBlob.mock.calls[0]?.[1]).toBe("part-4f2c-partial.step");
  });

  it("still REFUSES when the failure left no body behind it — the control", async () => {
    // Acceptance criterion 3, at the component tier. Without this case,
    // "export the last good body" degenerates into "always export" and every
    // other test in this file still passes.
    renderPart(brokenBeforeAnyBody());
    expect(screen.getByTestId("part-export-controls")).toHaveAttribute(
      "data-export-state",
      "no-body",
    );
    expect(screen.getByTestId("part-export-status")).toHaveTextContent(
      "Fillet1 failed",
    );
    expect(screen.getByTestId("part-export-notice")).toHaveTextContent(
      "Fillet1 failed and nothing else made a body",
    );

    fireEvent.click(screen.getByTestId("part-export-step"));
    fireEvent.click(screen.getByTestId("part-export-stl"));
    // No request, no file — and the server would have refused too (422).
    expect(exportPartTree).not.toHaveBeenCalled();
    expect(downloadBlob).not.toHaveBeenCalled();
  });

  it("marks a rolled-back export partial in the FILENAME, not only on screen", async () => {
    renderPart(rolledBack());
    expect(screen.getByTestId("part-export-status")).toHaveTextContent(
      "Partial",
    );

    fireEvent.click(screen.getByTestId("part-export-step"));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    // A file outlives the screen that explained it.
    expect(downloadBlob.mock.calls[0]?.[1]).toBe("part-4f2c-partial.step");
  });

  it("keeps the sketch-only tree's honest No body state ", () => {
    renderPart(sketchOnly());
    expect(screen.getByTestId("part-export-status")).toHaveTextContent(
      "No body",
    );
    expect(screen.getByTestId("part-export-step")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByTestId("part-export-notice")).toHaveTextContent(
      "No body",
    );
  });
});
