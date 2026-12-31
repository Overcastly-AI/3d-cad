/**
 * OK closes a feature's editor only once the server has the change. After
 * "Press OK again" the part may not have been re-read, and the old read this
 * window still holds is what the editor was opened from: it looked saved.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, type Mock, vi } from "vitest";

import * as parts from "../../api/parts";
import type { FeatureResponse } from "../../api/parts";
import { forgetInMemory } from "../../api/ownWrites";
import { useFeatureSubmit } from "./useFeatureSubmit";

const extrude = (distance_mm: number) =>
  ({
    id: "f",
    name: "Extrude1",
    updated_at: `at ${distance_mm}`,
    feature: { type: "extrude", version: 1, params: { distance_mm } },
  }) as unknown as FeatureResponse;
const tree = (version: number, distance: number) =>
  ({ tree_version: version, features: [extrude(distance)] }) as never;

const update = () => vi.mocked(parts.updateFeature);
let setEditor: Mock<(next: unknown) => void>;
let setEditorError: Mock<(next: unknown) => void>;
let ok: () => Promise<void>;

/** Opened at 20; another window made it 30, and OK said so. */
beforeEach(async () => {
  let version = 2;
  vi.spyOn(parts, "fetchFeatureTree").mockImplementation(async () =>
    tree(version, 30),
  );
  vi.spyOn(parts, "updateFeature").mockImplementation(async (_, __, body) => {
    if (body.expected_tree_version !== version) {
      throw new parts.StaleTreeVersionError("stale");
    }
    version += 1;
    return { feature: extrude(20), tree_version: version } as never;
  });
  const client = new QueryClient();
  client.setQueryData(["features", "p"], tree(1, 20));
  setEditor = vi.fn();
  setEditorError = vi.fn();
  const endTreeWrite = vi.fn();
  const props = {
    partId: "p",
    lengthUnit: "mm" as const,
    formulaSession: null,
    editor: { kind: "extrude", mode: "edit", featureId: "f" } as never,
    features: [extrude(20)],
    setSelectedFeatureId: vi.fn(),
    setSavingEditor: vi.fn(),
    onClosedFailure: vi.fn(),
    setEditorError,
    setEditor,
    // The re-read fails: the window keeps what it had.
    refreshTreeAndBody: vi.fn(async () => undefined),
    beginTreeWrite: vi.fn(),
    endTreeWrite,
    noteWrittenTreeVersion: vi.fn(),
  };
  const { result } = renderHook(() => useFeatureSubmit(props), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  ok = async () => {
    endTreeWrite.mockClear();
    act(() => result.current.submitExtrude({ distance_mm: 20 } as never));
    await waitFor(() => expect(endTreeWrite).toHaveBeenCalled());
  };
  await ok();
  expect(setEditorError).toHaveBeenLastCalledWith(
    expect.stringMatching(/Press OK again/),
  );
  expect(setEditor).not.toHaveBeenCalled();
  update().mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  forgetInMemory();
});

it("saves on the second OK, then closes", async () => {
  await ok();
  expect(update()).toHaveBeenCalledOnce();
  expect(update().mock.calls[0]?.[2].expected_tree_version).toBe(2);
  expect(setEditor).toHaveBeenCalledWith(null);
});

it("stays open and says it is not saved while the part cannot be read", async () => {
  vi.mocked(parts.fetchFeatureTree).mockRejectedValue(
    new TypeError("Failed to fetch"),
  );
  await ok();
  expect(setEditor).not.toHaveBeenCalled();
  expect(setEditorError).toHaveBeenLastCalledWith(
    "Not saved. Loft could not read the part. Try again.",
  );
});
