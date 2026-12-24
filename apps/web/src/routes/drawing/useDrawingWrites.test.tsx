/** Two edits made one straight after the other both land. */
import { QueryClient } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { updateSheet } from "../../api/drawings";
import { useDrawingWrites } from "./useDrawingWrites";
import { useSheetRelease } from "./useSheetRelease";

vi.mock("../../api/drawings", () => ({
  updateSheet: vi.fn(),
  updateDimension: vi.fn(),
}));

const SHEET = {
  id: "sheet",
  title_block: { format: "full", title: null, part_number: null },
  revisions: [],
} as never;

function setup(shownVersion = 1) {
  const client = new QueryClient();
  client.setQueryData(["drawing", "d"], {
    doc_version: 1,
    sheets: [{ sheet: SHEET }],
  });
  const setActionError = vi.fn();
  const { result, rerender } = renderHook(
    (at: { shownVersion: number }) => {
      const write = useDrawingWrites("d", client, setActionError);
      const release = useSheetRelease(
        { sheet: SHEET, shownSheet: SHEET, ...at },
        { drawingId: "d", queryClient: client, setActionError, write },
      );
      return { write, release };
    },
    { initialProps: { shownVersion } },
  );
  return { result, rerender, setActionError };
}

describe("edits of a drawing", () => {
  // The server: refuses any version but its own, and keeps what it is sent.
  let version = 1;
  beforeEach(() => {
    version = 1;
    vi.mocked(updateSheet).mockReset();
    vi.mocked(updateSheet).mockImplementation(async (_d, _s, body) => {
      if (body.expected_version !== version) throw new Error("out of date");
      version += 1;
      return {
        doc_version: version,
        sheet: { ...(SHEET as object), ...body },
      } as never;
    });
  });

  it("sends the second against the version and the text of the first", async () => {
    const { result, setActionError } = setup();
    await act(async () => {
      result.current.release.handleCommitCell("title", "Bracket");
      result.current.release.handleCommitCell("part_number", "LB-1042");
      // Any other edit takes its turn in the same queue.
      await result.current.write(async (now) => {
        expect(now.version).toBe(3);
        return { doc_version: 4 };
      }, "no");
    });
    expect(vi.mocked(updateSheet).mock.lastCall?.[2]).toMatchObject({
      expected_version: 2,
      title_block: { title: "Bracket", part_number: "LB-1042" },
    });
    expect(setActionError).not.toHaveBeenCalledWith(expect.any(String));
  });

  it("goes on after an edit that was refused, and says which it was", async () => {
    const { result, setActionError } = setup();
    await act(async () => {
      const refused = result.current.write(() => {
        throw new Error("refused");
      }, "no");
      expect(await refused).toBeNull();
      expect(setActionError).toHaveBeenLastCalledWith("refused");
      result.current.release.handleCommitCell("title", "Bracket");
    });
    expect(version).toBe(2);
  });

  it("offers a cell its newest text until the sheet prints it", async () => {
    const { result, rerender } = setup();
    await act(async () =>
      result.current.release.handleCommitCell("title", "Bracket"),
    );
    expect(result.current.release.keptText("title")).toBe("Bracket");
    rerender({ shownVersion: 2 });
    expect(result.current.release.keptText("title")).toBeUndefined();
  });
});
