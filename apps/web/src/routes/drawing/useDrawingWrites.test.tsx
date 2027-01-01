/** Edits made one straight after the other all land, each in its own place. */
import { QueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { stepDrawingHistory, updateSheet } from "../../api/drawings";
import { exportDrawing } from "../../api/exportDrawing";
import { useDrawingExport } from "./useDrawingExport";
import { useDrawingHistory } from "./useDrawingHistory";
import { useDrawingWrites } from "./useDrawingWrites";
import { useSheetRelease } from "./useSheetRelease";

vi.mock("../../api/drawings", async (original) => ({
  ...(await original<object>()),
  updateSheet: vi.fn(),
  stepDrawingHistory: vi.fn(),
}));
vi.mock("../../api/exportDrawing", async (original) => ({
  ...(await original<object>()),
  exportDrawing: vi.fn(),
}));
vi.mock("../../api/exportPart", () => ({ downloadBlob: vi.fn() }));

const row = (revision: string) => ({
  revision,
  description: "",
  date: "",
  by: "",
});
const sheetOf = (letters: string, id = "sheet") =>
  ({
    id,
    title_block: { format: "full", title: null, part_number: null },
    revisions: [...letters].map(row),
  }) as never;
const treeOf = (version: number, sheet: unknown) =>
  ({
    doc_version: version,
    can_undo: true,
    can_redo: false,
    drawing: { name: "d" },
    sheets: [{ sheet }],
  }) as never;

interface Shown {
  sheet: never;
  shownSheet: never;
  shownVersion: number;
  sheetOutdated?: boolean;
}

function setup(letters = "") {
  const client = new QueryClient();
  const first = sheetOf(letters);
  client.setQueryData(["drawing", "d"], treeOf(1, first));
  const setActionError = vi.fn();
  const { result, rerender } = renderHook(
    (at: Shown) => {
      const writes = useDrawingWrites("d", client, setActionError);
      const ctx = {
        drawingId: "d",
        queryClient: client,
        setActionError,
        ...writes,
      };
      const tree = client.getQueryData(["drawing", "d"]) as never;
      return {
        ...writes,
        release: useSheetRelease(at, ctx),
        history: useDrawingHistory({ tree }, ctx, {
          writing: false,
          lockReason: null,
          onRestored: () => undefined,
        }).history,
        exports: useDrawingExport(
          {
            tree,
            hasLayout: true,
            activeSheetId: "sheet",
            composed: undefined,
            shownVersion: at.shownVersion,
            sheetOutdated: at.sheetOutdated ?? false,
          },
          ctx,
        ),
      };
    },
    {
      initialProps: {
        sheet: first,
        shownSheet: first,
        shownVersion: 1,
      } as Shown,
    },
  );
  const type = (key: string, text: string) => {
    act(() => result.current.release.handleEditCell(key));
    act(() => result.current.release.handleCommitCell(text));
  };
  /** Another edit of the drawing, on the server and read back. */
  const now = (version: number, sheet: never) =>
    client.setQueryData(["drawing", "d"], treeOf(version, sheet));
  return { result, rerender, setActionError, type, now };
}

describe("edits of a drawing", () => {
  // The server: refuses any version but its own, and keeps what it is sent.
  let version = 1;
  let sheet: object = {};
  beforeEach(() => {
    version = 1;
    sheet = sheetOf("");
    vi.clearAllMocks();
    vi.mocked(updateSheet).mockImplementation(async (_d, _s, body) => {
      if (body.expected_version !== version) throw new Error("out of date");
      version += 1;
      sheet = { ...sheet, ...body };
      return { doc_version: version, sheet } as never;
    });
  });
  const sent = () => vi.mocked(updateSheet).mock.lastCall?.[2];

  it("sends the second against the version and the text of the first", async () => {
    const { result, type } = setup();
    type("title", "Bracket");
    type("part_number", "LB-1042");
    // Any other edit takes its turn in the same queue.
    expect(await act(() => result.current.inTurn((now) => now.version))).toBe(
      3,
    );
    expect(sent()).toMatchObject({
      expected_version: 2,
      title_block: { title: "Bracket", part_number: "LB-1042" },
    });
    expect(result.current.release.unsaved).toEqual([]);
  });

  it("hands back the text of a refused edit, and goes on", async () => {
    const { result, type } = setup();
    vi.mocked(updateSheet).mockRejectedValueOnce(new Error("refused"));
    type("title", "Bracket");
    type("part_number", "LB-1042");
    await waitFor(() =>
      expect(result.current.release.unsaved).toEqual([
        { label: "Title", text: "Bracket", reason: "refused" },
      ]),
    );
    await waitFor(() => expect(version).toBe(2));
    expect(result.current.release.keptText("title")).toBeUndefined();
  });

  it("offers a cell its newest text until the sheet prints it", async () => {
    const { result, rerender, type } = setup();
    type("title", "Bracket");
    await waitFor(() => expect(result.current.release.releaseBusy).toBe(false));
    expect(result.current.release.keptText("title")).toBe("Bracket");
    const next = sheetOf("");
    rerender({ sheet: next, shownSheet: next, shownVersion: 2 });
    rerender({ sheet: next, shownSheet: next, shownVersion: 2 });
    expect(result.current.release.keptText("title")).toBeUndefined();
  });

  it("keeps an open cell with its revision when the sheet is swapped", () => {
    const { result, rerender } = setup("ABC");
    act(() => result.current.release.handleEditCell("revision:1:date"));
    const id = result.current.release.editingId;
    const swap = (letters: string, shownVersion: number) => {
      const next = sheetOf(letters);
      rerender({ sheet: next, shownSheet: next, shownVersion });
      const { editingCell, editingGone, editingId } = result.current.release;
      expect(editingId).toBe(id);
      return [editingCell, editingGone];
    };
    expect(swap("BC", 2)).toEqual(["revision:0:date", false]);
    expect(swap("C", 3)[1]).toBe(true);
    expect(swap("ABC", 4)).toEqual(["revision:1:date", false]);
  });

  it("saves in the revision that was clicked, or in none", async () => {
    const { result, type, now } = setup("AB");
    // On the server A went and C came; the sheet on screen still says A, B.
    sheet = sheetOf("BC");
    version = 3;
    now(3, sheet as never);
    type("revision:1:date", "2026-12-21");
    await waitFor(() => expect(version).toBe(4));
    expect(sent()?.revisions).toEqual([
      { ...row("B"), date: "2026-12-21" },
      row("C"),
    ]);
    type("revision:0:date", "2026-12-20");
    await waitFor(() =>
      expect(result.current.release.unsaved).toEqual([
        {
          label: "Revision date",
          text: "2026-12-20",
          reason: "That revision is no longer in the table.",
        },
      ]),
    );
    expect(version).toBe(4);
  });

  it("sends text typed during an undo after it, against its version", async () => {
    const { result, type } = setup();
    let undone: (tree: never) => void = () => undefined;
    vi.mocked(stepDrawingHistory).mockReturnValue(
      new Promise((resolve) => (undone = resolve)),
    );
    act(() => result.current.history.onUndo());
    type("title", "Bracket");
    await act(async () => undefined);
    expect(updateSheet).not.toHaveBeenCalled();
    version = 2;
    await act(async () => undone(treeOf(2, sheet)));
    await waitFor(() => expect(version).toBe(3));
    expect(result.current.release.unsaved).toEqual([]);
  });

  it("undoes once for each press, and stops at a step that fails", async () => {
    const { result } = setup();
    const versions: number[] = [];
    vi.mocked(stepDrawingHistory).mockImplementation(async (_d, _s, at) => {
      versions.push(at);
      return treeOf(at + 1, sheet);
    });
    act(() => {
      result.current.history.onUndo();
      result.current.history.onUndo();
      // Nothing to redo until those are done, and the server says there is not.
      result.current.history.onRedo();
    });
    expect(await act(() => result.current.inTurn((now) => now.version))).toBe(
      3,
    );
    expect(versions).toEqual([1, 2]);

    vi.mocked(stepDrawingHistory).mockClear();
    vi.mocked(stepDrawingHistory).mockRejectedValue(new Error("offline"));
    act(() => {
      result.current.history.onUndo();
      result.current.history.onUndo();
    });
    await act(() => result.current.inTurn(() => undefined));
    expect(stepDrawingHistory).toHaveBeenCalledTimes(1);
  });

  it.each(["Pdf", "Dxf", "Svg"] as const)(
    "exports a %s only once the edit before it is saved",
    async (format) => {
      const { result, type } = setup();
      vi.mocked(exportDrawing).mockResolvedValue({} as never);
      let save: () => void = () => undefined;
      vi.mocked(updateSheet).mockReturnValue(
        new Promise((resolve) => {
          save = () => resolve({ doc_version: 2, sheet } as never);
        }),
      );
      type("title", "Bracket");
      act(() => result.current.exports[`handleExport${format}`]());
      await act(async () => undefined);
      expect(exportDrawing).not.toHaveBeenCalled();
      await act(async () => save());
      // The browser's own SVG would be of the old sheet: the server draws it.
      await waitFor(() =>
        expect(vi.mocked(exportDrawing).mock.lastCall?.[1]).toBe(
          format.toLowerCase(),
        ),
      );
    },
  );

  it("does not write out a sheet whose part has changed", async () => {
    const { result, rerender } = setup();
    vi.mocked(exportDrawing).mockResolvedValue({} as never);
    const first = sheetOf("");
    rerender({
      sheet: first,
      shownSheet: first,
      shownVersion: 1,
      sheetOutdated: true,
    });
    act(() => result.current.exports.handleExportSvg());
    await waitFor(() =>
      expect(vi.mocked(exportDrawing).mock.lastCall?.[1]).toBe("svg"),
    );
  });

  it("keeps a refused edit's message through what was queued behind it", async () => {
    const { result, setActionError } = setup();
    vi.mocked(exportDrawing).mockResolvedValue({} as never);
    act(() => {
      void result.current.write(
        () => Promise.reject(new Error("refused")),
        "not saved",
      );
      void result.current.write(async () => null, "not saved");
      result.current.exports.handleExportPdf();
    });
    await waitFor(() => expect(exportDrawing).toHaveBeenCalled());
    await waitFor(() => expect(result.current.exports.exporting).toBe(false));
    expect(setActionError).toHaveBeenLastCalledWith("refused");
  });

  it("keeps the message that came up while a dropped view waited", async () => {
    const { result, setActionError } = setup();
    await act(() =>
      result.current.write(
        () => Promise.reject(new Error("refused")),
        "not saved",
      ),
    );
    act(() =>
      result.current.release.handleSheetEdit({ size: "A4" }, undefined, true),
    );
    await waitFor(() => expect(version).toBe(2));
    expect(setActionError).toHaveBeenLastCalledWith("refused");
  });

  it("exports a view dropped during a save where it was dropped", async () => {
    const { result } = setup();
    vi.mocked(exportDrawing).mockResolvedValue({} as never);
    let over = () => undefined as void;
    act(() => {
      over = result.current.exports.waitForDrop();
      result.current.exports.handleExportPdf();
    });
    await act(() => result.current.inTurn(() => undefined));
    expect(exportDrawing).not.toHaveBeenCalled();
    let savedAs = 0;
    vi.mocked(exportDrawing).mockImplementation(async () => {
      savedAs = version;
      return {} as never;
    });
    act(() => {
      result.current.release.handleSheetEdit({ size: "A4" }, undefined, true);
      over();
    });
    await waitFor(() => expect(savedAs).toBe(2));
  });
});
