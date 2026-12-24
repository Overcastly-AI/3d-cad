import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GeometryBusyError } from "../../api/geometryBusy";
import type { RibParams } from "../../api/partTypes";
import { fetchRibPreview } from "../../api/ribPreview";
import { useRibPreviewStore } from "../../features/ribPreviewStore";
import { RIB_QUIET_MS, useRibPreview } from "./useRibPreview";

vi.mock("../../api/ribPreview", () => ({ fetchRibPreview: vi.fn() }));
vi.mock("../../api/measure", async (original) => ({
  ...(await original<typeof import("../../api/measure")>()),
  fetchEvaluationRequest: vi.fn(() => Promise.resolve({ features: [] })),
}));

const ask = vi.mocked(fetchRibPreview);
const RESULT = { triangles: [], edges: [], volume_mm3: 5 };
const params = (thickness: number) =>
  ({ thickness_mm: thickness }) as unknown as RibParams;
const store = () => useRibPreviewStore.getState();
const settle = (ms = RIB_QUIET_MS + 10) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

interface Props {
  part: string;
  tree: number;
}
let view: { rerender: (props: Props) => void; unmount: () => void };

beforeEach(() => {
  vi.useFakeTimers();
  ask.mockReset();
  ask.mockResolvedValue(RESULT);
  const client = new QueryClient();
  view = renderHook(
    ({ part, tree }: Props) => useRibPreview(part, tree, null),
    {
      initialProps: { part: "a", tree: 1 },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
});
afterEach(() => {
  view.unmount();
  store().setRequest(null);
  vi.useRealTimers();
});

describe("useRibPreview", () => {
  it("asks once the values rest, for the last of them", async () => {
    store().setRequest(params(1));
    store().setRequest(params(2));
    await settle();
    expect(ask.mock.calls.map(([body]) => body.params.thickness_mm)).toEqual([
      2,
    ]);
    expect(store().settled).toBe(true);
    expect(store().result).toEqual(RESULT);
  });

  it("aborts an ask that is superseded or closed", async () => {
    const signals: AbortSignal[] = [];
    ask.mockImplementation((_, signal) => {
      signals.push(signal as AbortSignal);
      return new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    });
    store().setRequest(params(1));
    await settle();
    store().setRequest(params(2));
    await settle();
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
    store().setRequest(null);
    expect(signals[1]?.aborted).toBe(true);
    await settle();
    expect(store().failure).toBeNull();
  });

  it("waits out a busy server, and gives up one that never answers", async () => {
    ask
      .mockRejectedValueOnce(new GeometryBusyError("at capacity", 3_000))
      .mockRejectedValue(new GeometryBusyError("takes too long", 0, true));
    store().setRequest(params(1));
    await settle();
    expect(store().settled).toBe(false);
    await settle(120_000);
    expect(ask).toHaveBeenCalledTimes(3); // the refusal does not count
    expect(store().failure).toBe("takes too long");
  });

  it("asks again when the tree changes, and trusts no older answer", async () => {
    store().setRequest(params(1));
    await settle();
    view.rerender({ part: "a", tree: 2 });
    expect(store().settled).toBe(false);
    await settle();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(store().settled).toBe(true);
  });

  it("drops the rib of a part that is left", async () => {
    store().setRequest(params(1));
    await settle();
    const before = store().request;
    view.rerender({ part: "b", tree: 1 });
    expect(store().result).toBeNull();
    expect(store().settled).toBe(false);
    expect(store().request).not.toBe(before);
  });
});
