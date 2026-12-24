/** WHICH BODY IS OFFERED to a pick: the one drawn, and never the tip in an edit. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as measure from "../../api/measure";
import type { PickBodyState } from "../../features/editPreview";
import { PICK_BODY_UNREAD } from "../../viewport/pickTargets";
import { usePickOverlays } from "./usePickOverlays";

type Params = Parameters<typeof usePickOverlays>[0];

const body = (id: string) => ({
  id,
  name: id,
  rolled_back: false,
  feature: { type: "extrude", version: 1, params: {} },
});

function params(
  pickBody: PickBodyState,
  editedId: string | null,
  kind = "hole",
): Params {
  const tree = { features: [body("e"), body("h"), body("e2")] };
  return {
    partId: "p",
    mode: "off",
    tree: { data: tree },
    treeVersion: 4,
    evaluation: { data: { tree_version: 4, features: [] } },
    meshGlbId: "tip",
    editor:
      editedId === null
        ? { kind, mode: "create" }
        : { kind, mode: "edit", featureId: editedId },
    displayTree: tree,
    drawnBeforeId: pickBody === "ready" ? editedId : null,
    pickBody,
    hasBody: true,
    hasPickTargets: pickBody !== "none" && pickBody !== "failed",
    facePicking: false,
    datumFacePick: kind === "hole" ? null : "extrude-to-face",
    holePick: kind === "hole" ? "face" : null,
    holePreview: null,
    measureActive: false,
    selectedFeatureId: null,
    scopedFeatureIds: null,
  } as unknown as Params;
}

function offered(initial: Params) {
  const spy = vi
    .spyOn(measure, "fetchPartOverlay")
    .mockImplementation(async (_part, before) => {
      const faces = [{ index: 0, of: before ?? "tip" }];
      return { faces, edges: [], vertices: [] } as never;
    });
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const hook = renderHook((p: Params) => usePickOverlays(p), {
    wrapper,
    initialProps: initial,
  });
  return { ...hook, spy };
}

afterEach(() => vi.restoreAllMocks());

describe("usePickOverlays: the body a pick is offered", () => {
  it("is the body before the hole being edited, once that is drawn", async () => {
    const { result, rerender, spy } = offered(params("loading", "h"));
    expect(result.current.holePickableFaces).toBeNull();
    expect(result.current.holePickRefusal).toBeNull();
    expect(spy).not.toHaveBeenCalled();

    rerender(params("ready", "h"));
    await waitFor(() =>
      expect(result.current.holePickableFaces).toEqual([{ index: 0, of: "h" }]),
    );
    expect(result.current.pickAnchorFeatureId).toBe("e");
    expect(spy.mock.calls.every(([, before]) => before === "h")).toBe(true);
  });

  it("is the body before the extrude for its To Face pick", async () => {
    const { result } = offered(params("ready", "e2", "extrude"));
    await waitFor(() =>
      expect(result.current.datumPickableFaces).toEqual([
        { index: 0, of: "e2" },
      ]),
    );
  });

  it("is the tip while creating", async () => {
    const { result } = offered(params("tip", null));
    await waitFor(() =>
      expect(result.current.holePickableFaces).toEqual([
        { index: 0, of: "tip" },
      ]),
    );
  });

  it("is nothing, with the reason, when no body comes before or it is unread", () => {
    const none = offered(params("none", "e"));
    expect(none.result.current.holePickableFaces).toBeNull();
    expect(none.result.current.holePickRefusal).toMatch(/^Add a feature/);
    const failed = offered(params("failed", "h"));
    expect(failed.result.current.holePickRefusal).toBe(PICK_BODY_UNREAD);
    expect(failed.spy).not.toHaveBeenCalled();
  });
});
