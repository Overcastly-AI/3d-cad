import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchBlendPreview } from "../../api/blendPreview";
import { useBlendPreviewStore } from "../../features/blendPreviewStore";
import {
  type EdgePreviewRequest,
  useEdgePreviewStore,
} from "../../features/edgePreviewStore";
import { PREVIEW_QUIET_MS, useBlendPreview } from "./useBlendPreview";

vi.mock("../../api/blendPreview", () => ({ fetchBlendPreview: vi.fn() }));
vi.mock("../../api/measure", async (original) => ({
  ...(await original<typeof import("../../api/measure")>()),
  fetchEvaluationRequest: vi.fn(() => Promise.resolve({ features: [] })),
}));
vi.mock("../../api/mesh", async (original) => ({
  ...(await original<typeof import("../../api/mesh")>()),
  fetchBodyMesh: vi.fn(() => Promise.resolve(new ArrayBuffer(8))),
}));

const ask = vi.mocked(fetchBlendPreview);
const REQUEST = {
  edges: { kind: "all_edges" },
  chamfer: false,
} as unknown as EdgePreviewRequest;
const store = () => useBlendPreviewStore.getState();
const settle = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers();
  ask.mockReset();
  ask.mockResolvedValue({
    mesh_glb_id: "mesh",
    faces: [{ index: 6, corner: "convex" }],
    failed_edges: [],
  });
  const client = new QueryClient();
  renderHook(() => useBlendPreview("part", 1, null, 1), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  useEdgePreviewStore.setState({ request: REQUEST });
});
afterEach(() => {
  store().setSize(null);
  useEdgePreviewStore.setState({ request: null });
  vi.useRealTimers();
});

describe("useBlendPreview", () => {
  it("shows the built body once the value rests", async () => {
    store().setSize(2);
    expect(store().updating).toBe(true);
    await settle(PREVIEW_QUIET_MS + 10);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(store().shown?.faces.get(6)).toBe("convex");
    expect(store().updating).toBe(false);
  });

  it("asks nothing while the gauge is held, then once for where it was left", async () => {
    window.dispatchEvent(new Event("pointerdown"));
    for (const size of [2, 3, 4]) {
      store().setSize(size);
      await settle(PREVIEW_QUIET_MS * 3);
    }
    expect(ask).not.toHaveBeenCalled();
    window.dispatchEvent(new Event("pointerup"));
    await settle(PREVIEW_QUIET_MS + 10);
    expect(ask.mock.calls.map(([body]) => body.size_mm)).toEqual([4]);
  });

  it("says what fails and leaves the plain body", async () => {
    ask.mockResolvedValue({
      mesh_glb_id: null,
      faces: [],
      error: "too large",
      failed_edges: [4],
    });
    store().setSize(30);
    await settle(PREVIEW_QUIET_MS + 10);
    expect(store().shown).toBeNull();
    expect(store().failure).toEqual({ message: "too large", edges: [4] });
  });
});
