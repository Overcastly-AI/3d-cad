/**
 * The paper and its pick targets arrive together. They come from two requests
 * (the composed sheet, and the evaluate that says what each edge and hole centre
 * is), and a sheet drawn before the second one swallowed the click made on it.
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

const SHEET = { views: [] };

/** The drawing at a document version (every saved dimension bumps it). */
const drawingAt = (version: number) =>
  ({
    doc_version: version,
    sheets: [
      {
        sheet: { id: "sheet", size: "A3", orientation: "landscape" },
        views: [
          {
            id: "top",
            projection: "top",
            ref_document_id: "part",
            ref_document_kind: "part",
            scale: { numerator: 1, denominator: 1 },
          },
        ],
        dimensions: [],
        annotations: [],
      },
    ],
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
    vi.mocked(drawings.composeDrawingSheet).mockResolvedValue(SHEET as never);
  });

  it("holds a re-composed sheet until its picks have landed", async () => {
    const evaluated = { views: [], dimensions: [] } as never;
    vi.mocked(drawings.evaluateDrawingViews).mockResolvedValue(evaluated);
    const { client, result } = setup();
    await waitFor(() => expect(result.current.composed).toBeDefined());

    // A dimension is saved; this time the evaluate is the slower of the two.
    let land: (value: never) => void = () => undefined;
    vi.mocked(drawings.evaluateDrawingViews).mockReturnValue(
      new Promise<never>((resolve) => {
        land = resolve;
      }),
    );
    vi.mocked(drawings.fetchDrawing).mockResolvedValue(drawingAt(2));
    await act(() => client.invalidateQueries({ queryKey: ["drawing"] }));
    await waitFor(() => {
      expect(result.current.docVersion).toBe(2);
      expect(result.current.sheetQuery.isSuccess).toBe(true);
    });
    expect(drawings.evaluateDrawingViews).toHaveBeenCalledTimes(2);
    expect(result.current.composed).toBeUndefined();

    act(() => land(evaluated));
    await waitFor(() => expect(result.current.composed).toBeDefined());
    expect(result.current.evaluation).toBeDefined();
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
