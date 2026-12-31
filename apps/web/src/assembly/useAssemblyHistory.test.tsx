// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AssemblyGraphResponse } from "../api/assemblies";
import { forgetInMemory, noteOwnVersion } from "../api/ownWrites";
import { useAssemblyHistory } from "./useAssemblyHistory";

const undo = vi.hoisted(() => vi.fn());
vi.mock("../api/assemblies", async (original) => ({
  ...(await original<typeof import("../api/assemblies")>()),
  undoAssembly: undo,
}));

const graphAt = (doc_version: number, can_undo = true) =>
  ({ doc_version, can_undo, can_redo: false }) as AssemblyGraphResponse;

function setup(start: {
  graph: AssemblyGraphResponse;
  writing: boolean;
  writeError?: string;
}) {
  const client = new QueryClient();
  const refreshGraph = () => Promise.resolve();
  const onRestored = vi.fn();
  const hook = renderHook(
    (props: typeof start) =>
      useAssemblyHistory({
        assemblyId: "asm",
        writeError: null,
        refreshGraph,
        onRestored,
        ...props,
      }),
    {
      initialProps: start,
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  return { hook, onRestored };
}

afterEach(() => {
  undo.mockReset();
  sessionStorage.clear();
  forgetInMemory();
});

describe("undo in an assembly", () => {
  it("pressed while an edit is being saved, runs once it is, over its version", async () => {
    undo.mockResolvedValue(graphAt(9));
    // The first edit of all: there is nothing to undo until it is saved.
    const { hook, onRestored } = setup({
      graph: graphAt(7, false),
      writing: true,
    });
    act(() => hook.result.current.undo());
    expect(undo).not.toHaveBeenCalled();
    // The rows have changed, but the edit is not done with yet.
    noteOwnVersion("asm", 8);
    hook.rerender({ graph: graphAt(8), writing: true });
    expect(undo).not.toHaveBeenCalled();
    await act(async () => {
      hook.rerender({ graph: graphAt(8), writing: false });
      await Promise.resolve();
    });
    expect(undo.mock.calls).toEqual([["asm", 8]]);
    expect(onRestored).toHaveBeenCalledOnce();
  });

  it("says once what it could not take back, and the next step still runs", async () => {
    const notice = "Leaf A stays its own part: Motor mount uses it.";
    undo.mockResolvedValueOnce({ ...graphAt(9), notice });
    undo.mockResolvedValueOnce(graphAt(10));
    const { hook } = setup({ graph: graphAt(8), writing: false });
    const press = () =>
      act(async () => {
        hook.result.current.undo();
        await Promise.resolve();
      });
    await press();
    expect(hook.result.current.historyError).toEqual({
      step: "undo",
      tone: "kept",
      message: notice,
    });
    noteOwnVersion("asm", 9);
    hook.rerender({ graph: graphAt(9), writing: false });
    await press();
    expect(undo).toHaveBeenLastCalledWith("asm", 9);
    // Not said again, and not taken away unread.
    expect(hook.result.current.historyError?.message).toBe(notice);
    act(() => hook.result.current.dismissHistoryError());
    expect(hook.result.current.historyError).toBeNull();
  });

  it("is dropped when that edit is refused, also over another window's", async () => {
    for (const after of [7, 8]) {
      const { hook } = setup({ graph: graphAt(7), writing: true });
      act(() => hook.result.current.undo());
      await act(async () => {
        hook.rerender({
          graph: graphAt(after),
          writing: false,
          writeError: "Changed in another window.",
        });
        await Promise.resolve();
      });
      hook.rerender({ graph: graphAt(after), writing: false });
      expect(undo).not.toHaveBeenCalled();
    }
  });

  it("pressed twice, steps twice, the second over what the first made", async () => {
    let answer: (graph: AssemblyGraphResponse) => void = () => undefined;
    undo.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const { hook } = setup({ graph: graphAt(7), writing: false });
    await act(async () => {
      hook.result.current.undo();
      hook.result.current.undo();
      await Promise.resolve();
    });
    expect(undo.mock.calls).toEqual([["asm", 7]]);
    hook.rerender({ graph: graphAt(8), writing: false });
    await act(async () => {
      answer(graphAt(8));
      await Promise.resolve();
    });
    expect(undo.mock.calls).toEqual([
      ["asm", 7],
      ["asm", 8],
    ]);
  });

  it("never takes back what another window did after the edit it waited for", async () => {
    const { hook } = setup({ graph: graphAt(14), writing: true });
    act(() => hook.result.current.undo());
    // This window's delete made 15, another window's new part 16.
    noteOwnVersion("asm", 15);
    await act(async () => {
      hook.rerender({ graph: graphAt(16), writing: false });
      await Promise.resolve();
    });
    expect(undo).not.toHaveBeenCalled();
    expect(hook.result.current.historyError).toMatchObject({
      step: "undo",
      tone: "resynced",
    });
    // Pressed again, over what is now on screen, it is meant.
    undo.mockResolvedValue(graphAt(17));
    await act(async () => {
      hook.result.current.undo();
      await Promise.resolve();
    });
    expect(undo.mock.calls).toEqual([["asm", 16]]);
  });

  it("never takes back what another window did between two steps", async () => {
    let answer: (graph: AssemblyGraphResponse) => void = () => undefined;
    undo.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const { hook } = setup({ graph: graphAt(7), writing: false });
    await act(async () => {
      hook.result.current.undo();
      hook.result.current.undo();
      hook.result.current.undo();
      await Promise.resolve();
    });
    // The first step made 8; another window's edit is 9.
    noteOwnVersion("asm", 8);
    hook.rerender({ graph: graphAt(9), writing: false });
    await act(async () => {
      answer(graphAt(8));
      await Promise.resolve();
    });
    expect(undo.mock.calls).toEqual([["asm", 7]]);
    expect(hook.result.current.historyError?.tone).toBe("resynced");
  });

  it("is dropped after a refusal that is told elsewhere, as a setting's is", async () => {
    for (const after of [7, 8]) {
      const { hook } = setup({ graph: graphAt(7), writing: true });
      act(() => hook.result.current.undo());
      await act(async () => {
        hook.rerender({ graph: graphAt(after), writing: false });
        await Promise.resolve();
      });
      expect(undo).not.toHaveBeenCalled();
      expect(hook.result.current.historyError?.tone).toBe(
        after === 7 ? undefined : "resynced",
      );
    }
  });

  it("stops at a step that fails, and says so", async () => {
    undo.mockRejectedValue(new Error("The server is not there."));
    const { hook } = setup({ graph: graphAt(7), writing: false });
    await act(async () => {
      hook.result.current.undo();
      hook.result.current.undo();
      await Promise.resolve();
    });
    expect(undo).toHaveBeenCalledOnce();
    expect(hook.result.current.historyError?.message).toBe(
      "The server is not there.",
    );
  });
});
