import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchBlendPreview } from "../../api/blendPreview";
import { GeometryBusyError } from "../../api/geometryBusy";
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

interface Versions {
  tree: number;
  evaluated: number | undefined;
}
let view: { rerender: (props: Versions) => void };

beforeEach(() => {
  vi.useFakeTimers();
  ask.mockReset();
  ask.mockResolvedValue({
    mesh_glb_id: "mesh",
    faces: [{ index: 6, corner: "convex" }],
    failed_edges: [],
    size_fit: "unrelated",
    fail_together: false,
  });
  const client = new QueryClient();
  view = renderHook(
    ({ tree, evaluated }: Versions) =>
      useBlendPreview("part", tree, null, evaluated),
    {
      initialProps: { tree: 1, evaluated: 1 } as Versions,
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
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
      size_fit: "too_large",
      fail_together: false,
    });
    store().setSize(30);
    await settle(PREVIEW_QUIET_MS + 10);
    expect(store().shown).toBeNull();
    expect(store().failure).toEqual({
      message: "too large",
      edges: [4],
      sizeMm: 30,
      sizeFit: "too_large",
      together: false,
    });
  });

  it("aborts a preview a newer value supersedes", async () => {
    const signals: AbortSignal[] = [];
    ask.mockImplementation((_, signal) => {
      signals.push(signal as AbortSignal);
      return new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    });
    store().setSize(2);
    await settle(PREVIEW_QUIET_MS + 10);
    store().setSize(3);
    expect(signals.map((s) => s.aborted)).toEqual([true]);
    await settle(PREVIEW_QUIET_MS + 10);
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
    expect(store().failure).toBeNull();
    store().setSize(null); // the dialog closed
    expect(signals[1]?.aborted).toBe(true);
  });

  it("waits out a busy server, and never calls that a failure", async () => {
    ask
      .mockRejectedValueOnce(new GeometryBusyError("at capacity", 3_000))
      .mockRejectedValueOnce(new GeometryBusyError("too many requests", 0));
    store().setSize(2);
    await settle(PREVIEW_QUIET_MS + 10);
    expect(store().busy).toBe(true);
    expect(store().failure).toBeNull();
    await settle(2_900);
    expect(ask).toHaveBeenCalledTimes(1);
    await settle(200);
    expect(ask).toHaveBeenCalledTimes(2);
    await settle(2_100); // the second wait doubles from a second
    expect(ask).toHaveBeenCalledTimes(3);
    expect(store().busy).toBe(false);
    expect(store().shown).not.toBeNull();
  });

  it("stops asking a busy server once the dialog closes", async () => {
    ask.mockRejectedValue(new GeometryBusyError("at capacity", 1_000));
    store().setSize(2);
    await settle(PREVIEW_QUIET_MS + 10);
    store().setSize(null);
    await settle(60_000);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(store().busy).toBe(false);
  });

  it("holds a saved preview through a slow rebuild", async () => {
    store().setSize(2);
    await settle(PREVIEW_QUIET_MS + 10);
    store().land("part");
    store().setSize(null);
    act(() => view.rerender({ tree: 2, evaluated: undefined }));
    await settle(10_000);
    expect(store().landing).toBe("saved");
    expect(store().shown).not.toBeNull();
    act(() => view.rerender({ tree: 2, evaluated: 2 }));
    expect(store().landing).toBe("rebuilt");
    await settle(2_100);
    expect(store().shown).toBeNull();
  });

  it("gives up a preview the server never answers, after two tries", async () => {
    const slow = () => new GeometryBusyError("takes too long", 0, true);
    ask
      .mockRejectedValueOnce(new GeometryBusyError("at capacity", 0))
      .mockRejectedValue(slow());
    store().setSize(2);
    await settle(PREVIEW_QUIET_MS + 10);
    await settle(1_100);
    expect(store().busy).toBe(true);
    await settle(120_000);
    expect(ask).toHaveBeenCalledTimes(3); // the refusal does not count
    expect(store().busy).toBe(false);
    expect(store().failure?.message).toBe("takes too long");
    store().setSize(3); // another size is another question
    await settle(PREVIEW_QUIET_MS + 10);
    expect(ask).toHaveBeenCalledTimes(4);
  });
});
