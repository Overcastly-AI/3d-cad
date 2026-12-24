import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  checkInterference,
  type EvaluateAssemblyRequest,
  type InterferenceResult,
} from "../api/assemblies";
import { useInterference } from "./useInterference";

vi.mock("../api/assemblies", () => ({ checkInterference: vi.fn() }));

const check = vi.mocked(checkInterference);
const world = (version: number) =>
  ({ assembly_id: "a", version }) as unknown as EvaluateAssemblyRequest;
const FOUND = { clashes: [] } as unknown as InterferenceResult;
const show = () => undefined;

const mount = () =>
  renderHook(
    ({ version, key }: { version: number; key: string }) =>
      useInterference(world(version), key, show),
    { initialProps: { version: 1, key: "saved" } },
  );

describe("useInterference", () => {
  beforeEach(() => check.mockReset());

  it("measures the world on screen, and drops the report when it changes", async () => {
    check.mockResolvedValue(FOUND);
    const { result, rerender } = mount();
    rerender({ version: 2, key: "joint preview" });
    act(() => result.current.run());
    await waitFor(() => expect(result.current.result).toBe(FOUND));
    expect(check).toHaveBeenCalledWith(world(2));
    rerender({ version: 1, key: "saved" });
    expect(result.current.result).toBeNull();
  });

  it("drops a report that lands after the preview it measured is gone", async () => {
    let land: (found: InterferenceResult) => void = () => undefined;
    check.mockReturnValue(new Promise((resolve) => (land = resolve)));
    const { result, rerender } = mount();
    act(() => result.current.run());
    rerender({ version: 2, key: "joint preview" });
    await act(async () => land(FOUND));
    expect(result.current.busy).toBe(false);
    expect(result.current.result).toBeNull();
  });
});
