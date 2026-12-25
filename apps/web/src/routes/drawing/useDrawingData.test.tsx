/**
 * The paper and its pick targets are swapped in together. They come from two
 * requests (the composed sheet, and the evaluate that says what each edge and hole
 * centre is): paper without picks swallows the click made on it, and no paper at
 * all takes an open cell and its text away.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as drawings from "../../api/drawings";
import { useDrawingData } from "./useDrawingData";

vi.mock("../../router", () => ({ drawingRoute: { useSearch: () => ({}) } }));
vi.mock("../../api/assemblies", () => ({
  fetchAssemblies: () => Promise.resolve([]),
  fetchAssemblyGraph: vi.fn(),
}));
vi.mock("../../api/parts", async (original) => ({
  ...(await original<object>()),
  fetchParts: () => Promise.resolve([]),
  fetchFeatureTree: () =>
    Promise.resolve({ part_id: "part", tree_version: 1, features: [] }),
}));
vi.mock("../../api/drawings", async (original) => ({
  ...(await original<object>()),
  fetchDrawing: vi.fn(),
  composeDrawingSheet: vi.fn(),
  evaluateDrawingViews: vi.fn(),
}));

const paper = (title: string) => ({ title, views: [] }) as never;
const picks = (name: string) =>
  ({ views: [], dimensions: [], part_error: { message: name } }) as never;

function later() {
  let land: (value: never) => void = () => undefined;
  const answer = new Promise<never>((resolve) => (land = resolve));
  return { answer, land: (value: never) => act(async () => land(value)) };
}

/** The drawing at a document version (every saved dimension bumps it). */
const drawingAt = (version: number, sheets = ["sheet"], source = "part") =>
  ({
    doc_version: version,
    sheets: sheets.map((id) => ({
      sheet: { id, size: "A3", orientation: "landscape" },
      views: [
        {
          id: "top",
          projection: "top",
          ref_document_id: source,
          ref_document_kind: "part",
          scale: { numerator: 1, denominator: 1 },
        },
      ],
      dimensions: [],
      annotations: [],
    })),
  }) as never;

function setup() {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const hook = renderHook(() => useDrawingData("drawing"), { wrapper });
  return { client, ...hook };
}

describe("useDrawingData: the sheet and its picks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(drawings.fetchDrawing).mockResolvedValue(drawingAt(1));
    vi.mocked(drawings.composeDrawingSheet).mockResolvedValue(paper("one"));
  });

  /** Version 1 on screen, then version 2 with both its answers on their way. */
  async function editing(next: never = drawingAt(2)) {
    vi.mocked(drawings.evaluateDrawingViews).mockResolvedValue(picks("one"));
    const hook = setup();
    await waitFor(() => expect(hook.result.current.composed).toBeDefined());
    const sheet = later();
    const evaluate = later();
    vi.mocked(drawings.composeDrawingSheet).mockReturnValue(sheet.answer);
    vi.mocked(drawings.evaluateDrawingViews).mockReturnValue(evaluate.answer);
    vi.mocked(drawings.fetchDrawing).mockResolvedValue(next);
    await act(() => hook.client.invalidateQueries({ queryKey: ["drawing"] }));
    await waitFor(() => expect(hook.result.current.docVersion).toBe(2));
    const shown = () => ({
      paper: hook.result.current.composed?.title,
      picks: hook.result.current.evaluation?.part_error?.message,
      version: hook.result.current.shownVersion,
      behind: hook.result.current.sheetBehind,
    });
    return { ...hook, sheet, evaluate, shown };
  }
  const OLD = { paper: "one", picks: "one", version: 1, behind: true };
  const NEW = { paper: "two", picks: "two", version: 2, behind: false };

  it("keeps the last sheet up and swaps paper and picks together", async () => {
    const { sheet, evaluate, shown } = await editing();
    expect(shown()).toEqual(OLD);
    await sheet.land(paper("two"));
    expect(shown()).toEqual(OLD);
    await evaluate.land(picks("two"));
    await waitFor(() => expect(shown()).toEqual(NEW));
  });

  it("waits for the paper too when the picks are first", async () => {
    const { sheet, evaluate, shown } = await editing();
    await evaluate.land(picks("two"));
    expect(shown()).toEqual(OLD);
    await sheet.land(paper("two"));
    await waitFor(() => expect(shown()).toEqual(NEW));
  });

  it("never shows one sheet's paper on another", async () => {
    const { result } = await editing(drawingAt(2, ["sheet", "second"]));
    expect(result.current.composed?.title).toBe("one");
    act(() => result.current.setActiveSheetIndex(1));
    expect(result.current.composed).toBeUndefined();
  });

  it("never shows one source's paper for another", async () => {
    const { result } = await editing(drawingAt(2, ["sheet"], "other part"));
    expect(result.current.composed).toBeUndefined();
  });

  it("still shows the sheet when the evaluate fails", async () => {
    vi.mocked(drawings.evaluateDrawingViews).mockRejectedValue(
      new Error("down"),
    );
    const { result } = setup();
    await waitFor(() => expect(result.current.composed).toBeDefined());
    expect(result.current.evaluation).toBeUndefined();
  });
});
