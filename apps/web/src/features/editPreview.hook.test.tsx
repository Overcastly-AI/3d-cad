import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as parts from "../api/parts";
import type { FeatureResponse, FeatureTreeResponse } from "../api/parts";
import {
  editPreviewKey,
  type PreviewedEditor,
  useEditPreview,
} from "./editPreview";

function feature(id: string): FeatureResponse {
  return {
    id,
    name: id,
    part_id: "p",
    order_index: 0,
    created_at: "2026-10-01T00:00:00Z",
    updated_at: "2026-10-01T00:00:00Z",
    rolled_back: false,
    feature: {
      type: "sketch",
      version: 1,
      params: {
        plane: { kind: "datum_plane", plane: "XY" },
        entities: [],
        constraints: [],
      },
    },
  };
}

const TREE: FeatureTreeResponse = {
  part_id: "p",
  tree_version: 9,
  rollback_feature_id: null,
  can_undo: true,
  can_redo: false,
  features: ["s", "e", "sh", "f"].map(feature),
};

const FULL = { mesh_glb_id: "tip-mesh" } as parts.EvaluateTreeResult;
const INPUT = { mesh_glb_id: "input-mesh" } as parts.EvaluateTreeResult;

afterEach(() => vi.restoreAllMocks());

describe("useEditPreview", () => {
  it("keys the partial body apart from the full evaluation, and lets go on close", async () => {
    const spy = vi
      .spyOn(parts, "evaluatePart")
      .mockImplementation(async (_id, _client, before) =>
        before === undefined ? FULL : INPUT,
      );
    const client = new QueryClient();
    client.setQueryData(["evaluate", "p", 9], FULL);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const editing: PreviewedEditor = {
      kind: "fillet",
      mode: "edit",
      featureId: "f",
    };
    const { result, rerender } = renderHook(
      ({ editor }: { editor: PreviewedEditor | null }) =>
        useEditPreview("p", TREE, editor),
      {
        wrapper,
        initialProps: { editor: editing as PreviewedEditor | null },
      },
    );

    await waitFor(() =>
      expect(result.current.inputMeshGlbId).toBe("input-mesh"),
    );
    // The query's abort signal rides along, so a superseded preview is let go.
    expect(spy).toHaveBeenCalledWith(
      "p",
      undefined,
      "f",
      expect.any(AbortSignal),
    );
    expect(result.current.displayTree?.rollback_feature_id).toBe("sh");
    expect(result.current.drawnBeforeId).toBe("f");
    expect(result.current.pickBody).toBe("ready");
    // The full evaluation's entry is untouched by the preview.
    expect(client.getQueryData(["evaluate", "p", 9])).toBe(FULL);
    expect(client.getQueryData(editPreviewKey("p", 9, "f"))).toBe(INPUT);

    // Cancel / Save closes the editor: the whole body, the stored tree.
    rerender({ editor: null });
    expect(result.current.inputMeshGlbId).toBeNull();
    expect(result.current.displayTree).toBe(TREE);
    expect(client.getQueryData(["evaluate", "p", 9])).toBe(FULL);
  });

  it("does not preview a create or the first feature, which has no body before it", () => {
    const spy = vi.spyOn(parts, "evaluatePart");
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    for (const editor of [
      { kind: "fillet", mode: "create" },
      { kind: "fillet", mode: "edit", featureId: "s" },
    ] as PreviewedEditor[]) {
      const { result } = renderHook(() => useEditPreview("p", TREE, editor), {
        wrapper,
      });
      expect(result.current.inputMeshGlbId).toBeNull();
      expect(result.current.displayTree).toBe(TREE);
      expect(result.current.drawnBeforeId).toBeNull();
      expect(result.current.pickBody).toBe(
        editor.mode === "create" ? "tip" : "none",
      );
    }
    expect(spy).not.toHaveBeenCalled();
  });

  /** Edit `f` with the input body answered by `answer`. */
  function editing(answer: () => Promise<parts.EvaluateTreeResult>) {
    vi.spyOn(parts, "evaluatePart").mockImplementation(answer);
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return renderHook(
      ({ tree }: { tree: FeatureTreeResponse }) =>
        useEditPreview("p", tree, {
          kind: "hole",
          mode: "edit",
          featureId: "f",
        }),
      { wrapper, initialProps: { tree: TREE } },
    );
  }

  it("offers nothing while the input body is on its way: the tip is drawn", () => {
    const { result } = editing(() => new Promise(() => undefined));
    expect(result.current.pickBody).toBe("loading");
    expect(result.current.drawnBeforeId).toBeNull();
    expect(result.current.displayTree).toBe(TREE);
  });

  it("says when the input body cannot be read, and when there is none", async () => {
    const failed = editing(() => Promise.reject(new Error("down")));
    await waitFor(() => expect(failed.result.current.pickBody).toBe("failed"));
    vi.restoreAllMocks();
    const bodyless = editing(() =>
      Promise.resolve({ mesh_glb_id: null } as parts.EvaluateTreeResult),
    );
    await waitFor(() => expect(bodyless.result.current.pickBody).toBe("none"));
    expect(bodyless.result.current.drawnBeforeId).toBeNull();
  });

  it("holds the input body across a save of the same edit, offering nothing", async () => {
    let calls = 0;
    const { result, rerender } = editing(() => {
      calls += 1;
      return calls === 1
        ? Promise.resolve(INPUT)
        : new Promise(() => undefined);
    });
    await waitFor(() => expect(result.current.pickBody).toBe("ready"));
    rerender({ tree: { ...TREE, tree_version: 10 } });
    expect(result.current.inputMeshGlbId).toBe("input-mesh");
    expect(result.current.pickBody).toBe("loading");
  });
});
