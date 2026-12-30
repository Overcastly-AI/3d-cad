/** WHICH BODY IS OFFERED to a pick: the one drawn, and never the tip in an edit. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as measure from "../../api/measure";
import type { PickBodyState } from "../../features/editPreview";
import { useEdgePickStore } from "../../features/edgePickStore";
import { PICK_BODY_UNREAD } from "../../viewport/pickTargets";
import { usePreselectStore } from "../../features/preselect";
import { usePartViewStore } from "../../viewport/partView";
import type { DrawnBody } from "./bodyOverlay";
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
    editor:
      editedId === null
        ? { kind, mode: "create" }
        : { kind, mode: "edit", featureId: editedId },
    displayTree: tree,
    drawnBody: {
      partId: "p",
      meshId: pickBody === "ready" ? `before-${editedId}` : "tip",
      builtFrom: 4,
      beforeId: pickBody === "ready" ? editedId : null,
    } satisfies DrawnBody,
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

/** The viewport has parsed and drawn this mesh. */
function draw(meshId: string | null) {
  act(() => usePartViewStore.setState({ pickMeshId: meshId }));
}

function offered(initial: Params, treeVersion = 4) {
  const spy = vi
    .spyOn(measure, "fetchPartOverlay")
    .mockImplementation(async (_part, before) => {
      const faces = [{ index: 0, of: before ?? "tip" }];
      const edges = [{ index: 0, of: before ?? "tip" }];
      return { overlay: { faces, edges, vertices: [] }, treeVersion } as never;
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

afterEach(() => {
  vi.restoreAllMocks();
  usePartViewStore.setState({ pickMeshId: null });
  useEdgePickStore.getState().close();
});

describe("usePickOverlays: the body a pick is offered", () => {
  it("is the body before the hole being edited, once that is drawn", async () => {
    draw("tip");
    const { result, rerender, spy } = offered(params("loading", "h"));
    expect(result.current.holePickableFaces).toBeNull();
    expect(result.current.holePickRefusal).toBeNull();
    expect(spy).not.toHaveBeenCalled();

    rerender(params("ready", "h"));
    draw("before-h");
    await waitFor(() =>
      expect(result.current.holePickableFaces).toEqual([{ index: 0, of: "h" }]),
    );
    expect(result.current.pickAnchorFeatureId).toBe("e");
    expect(spy.mock.calls.every(([, before]) => before === "h")).toBe(true);
  });

  it("is the body before the extrude for its To Face pick", async () => {
    draw("before-e2");
    const { result } = offered(params("ready", "e2", "extrude"));
    await waitFor(() =>
      expect(result.current.datumPickableFaces).toEqual([
        { index: 0, of: "e2" },
      ]),
    );
  });

  it("is the tip while creating", async () => {
    draw("tip");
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

  it("is nothing on a re-open from cache until the mesh it describes is drawn", async () => {
    // The first edit caches the earlier body's pick data.
    draw("before-h");
    const { result, rerender, spy } = offered(params("ready", "h"));
    act(() => useEdgePickStore.getState().open([], true));
    await waitFor(() =>
      expect(result.current.holePickableFaces).not.toBeNull(),
    );
    expect(useEdgePickStore.getState().overlay?.edges).toEqual([
      { index: 0, of: "h" },
    ]);
    rerender(params("tip", null));
    draw("tip");
    await waitFor(() =>
      expect(result.current.holePickableFaces).toEqual([
        { index: 0, of: "tip" },
      ]),
    );
    const asked = spy.mock.calls.length;

    // Edit again: the data is there at once, the mesh is still being parsed.
    rerender(params("ready", "h"));
    expect(result.current.picksReady).toBe(false);
    expect(result.current.holePickableFaces).toBeNull();
    expect(result.current.holeOverlayEdges).toBeNull();
    expect(useEdgePickStore.getState().overlay).toBeNull();

    draw("before-h");
    expect(result.current.holePickableFaces).toEqual([{ index: 0, of: "h" }]);
    expect(useEdgePickStore.getState().overlay?.edges).toEqual([
      { index: 0, of: "h" },
    ]);
    expect(spy.mock.calls.length).toBe(asked);
  });

  it("is nothing when the part changed between the mesh and its pick data", async () => {
    draw("tip");
    const { result, spy } = offered(params("tip", null), 5);
    await waitFor(() => expect(spy).toHaveBeenCalled());
    await act(async () => Promise.resolve());
    expect(result.current.holePickableFaces).toBeNull();
  });
});

it("the last face selected is the last one picked that is still flat", async () => {
  const signature = (z: number) => ({
    kind: "plane",
    normal: { x: 0, y: 0, z: 1 },
    centroid: { x: 0, y: 0, z },
    area_mm2: 100,
  });
  vi.spyOn(measure, "fetchPartOverlay").mockResolvedValue({
    overlay: {
      faces: [
        { index: 0, planar: true, signature: signature(0) },
        { index: 1, planar: false, signature: null },
        { index: 2, planar: true, signature: signature(20) },
      ],
      edges: [],
      vertices: [],
    },
    treeVersion: 4,
  } as never);
  draw("tip");
  const pick = (z: number) => ({ signature: signature(z), anchorId: "e2" });
  const select = (...zs: number[]) =>
    act(() =>
      usePreselectStore.getState().rememberFaces(zs.map(pick) as never),
    );
  select(20, 0);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}>
      {children}
    </QueryClientProvider>
  );
  const idle = { ...params("tip", null), editor: null, holePick: null };
  const { result } = renderHook(() => usePickOverlays(idle), { wrapper });
  await waitFor(() => expect(result.current.selectedFaces.last?.index).toBe(0));
  select(0, 20);
  expect(result.current.selectedFaces.last?.index).toBe(2);
  // A face the body no longer shows as flat.
  select(0, 99);
  expect(result.current.selectedFaces.last).toBeNull();
  act(() => usePreselectStore.getState().clear());
});

describe("with no command open", () => {
  const flat = {
    kind: "plane",
    normal: { x: 0, y: 0, z: 1 },
    centroid: { x: 0, y: 0, z: 9 },
    area_mm2: 100,
  };
  const FACES = [
    { index: 0, planar: true, signature: flat, feature_id: "e" },
    { index: 1, planar: false, signature: null, feature_id: "h" },
  ];
  const setSelectedFeatureId = vi.fn();

  function idle(selectedFeatureId: string | null, faces: object[] = FACES) {
    draw("tip");
    vi.spyOn(measure, "fetchPartOverlay").mockResolvedValue({
      overlay: { faces, edges: [], vertices: [] },
      treeVersion: 4,
    } as never);
    const client = new QueryClient();
    return renderHook(
      (more: Partial<Params>) =>
        usePickOverlays({
          ...params("tip", null),
          editor: null,
          holePick: null,
          selectedFeatureId,
          setSelectedFeatureId,
          ...more,
        }),
      {
        initialProps: {},
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
  }
  afterEach(() => {
    act(() => usePreselectStore.getState().clear());
    setSelectedFeatureId.mockClear();
  });

  it("a click selects the face, flat or round, and nothing else", async () => {
    const { result, rerender } = idle(null);
    act(() => result.current.selectedFaces.click({ face: 1, bodyFace: 1 }));
    expect(setSelectedFeatureId).toHaveBeenCalledWith(null);
    // Lit at once; its details follow.
    expect(result.current.selectedFaces.indices).toEqual([1]);
    await waitFor(() =>
      expect(result.current.selectedFaces.last?.index).toBe(1),
    );
    expect(usePreselectStore.getState().faces).toEqual([]);
    act(() => result.current.selectedFaces.click({ face: 0, bodyFace: 0 }));
    await waitFor(() =>
      expect(usePreselectStore.getState().faces).toEqual([
        { signature: flat, anchorId: "e2" },
      ]),
    );
    // A section's cut face is no face, and changes nothing.
    act(() => result.current.selectedFaces.click({ face: null, bodyFace: 0 }));
    expect(result.current.selectedFaces.indices).toEqual([0]);
    // Another mesh numbers other faces.
    act(() => result.current.selectedFaces.click({ face: 1, bodyFace: 1 }));
    draw("next");
    rerender({
      drawnBody: {
        partId: "p",
        meshId: "next",
        builtFrom: 4,
        beforeId: null,
      },
    });
    expect(result.current.selectedFaces.indices).toBeNull();
    draw("tip");
    rerender({});
    act(() => result.current.selectedFaces.click(null));
    expect(result.current.selectedFaces.indices).toBeNull();
  });

  /** The next mesh is drawn, with these faces. */
  function rebuild(faces: object[], hook: ReturnType<typeof idle>) {
    vi.mocked(measure.fetchPartOverlay).mockResolvedValue({
      overlay: { faces, edges: [], vertices: [] },
      treeVersion: 4,
    } as never);
    draw("next");
    hook.rerender({
      drawnBody: { partId: "p", meshId: "next", builtFrom: 4, beforeId: null },
    });
  }
  const moved = { ...flat, centroid: { x: 0, y: 0, z: 30 } };

  it("a tool gets the clicked face only while it is lit", async () => {
    const hook = idle(null);
    const { result } = hook;
    const tool = () => result.current.selectedFaces.selection;
    act(() => result.current.selectedFaces.click({ face: 0, bodyFace: 0 }));
    expect(tool()).toMatchObject({ faces: [], awaited: { face: 0 } });
    await waitFor(() =>
      expect(tool()).toMatchObject({
        faces: [{ signature: flat, anchorId: "e2" }],
        awaited: null,
      }),
    );
    // The same feature made another body, without that face.
    rebuild([{ ...FACES[0], signature: moved }], hook);
    expect(result.current.selectedFaces.indices).toBeNull();
    expect(tool()).toMatchObject({ faces: [], blendEdges: [] });
    await waitFor(() =>
      expect(usePreselectStore.getState()).toMatchObject({
        faces: [],
        clicked: null,
        clickedEdges: [],
      }),
    );
    // New sketch says so; Escape, or the next selection, forgets it.
    expect(tool().lost).toBe("changed");
    act(() => result.current.selectedFaces.clear());
    expect(tool().lost).toBeNull();
  });

  it("says a face is gone only when nothing left could be it", async () => {
    const down = { ...moved, normal: { x: 0, y: 0, z: -1 } };
    const other = { index: 0, planar: true, signature: down, feature_id: "h" };
    for (const [faces, lost] of [
      [[other], "gone"],
      // Its feature still has a face, or one still faces that way.
      [[{ ...other, feature_id: "e" }], "changed"],
      [[other, { ...other, signature: moved }], "changed"],
      // Nobody says which feature made what.
      [[{ ...other, feature_id: null }], "changed"],
    ] as const) {
      const hook = idle(null);
      const { selectedFaces } = hook.result.current;
      act(() => selectedFaces.click({ face: 0, bodyFace: 0 }));
      await waitFor(() =>
        expect(usePreselectStore.getState().faces).toHaveLength(1),
      );
      rebuild([...faces], hook);
      await waitFor(() => expect(usePreselectStore.getState().lost).toBe(lost));
      hook.unmount();
      act(() => usePreselectStore.getState().clear());
    }
  });

  it("finds the clicked face again under its new number", async () => {
    const hook = idle(null);
    const { result } = hook;
    act(() => result.current.selectedFaces.click({ face: 0, bodyFace: 0 }));
    await waitFor(() =>
      expect(result.current.selectedFaces.selection.faces).toHaveLength(1),
    );
    rebuild([FACES[1]!, { ...FACES[0], index: 5 }], hook);
    await waitFor(() =>
      expect(usePreselectStore.getState()).toMatchObject({
        clicked: { mesh: "next", face: 5 },
        faces: [{ signature: flat }],
      }),
    );
    expect(result.current.selectedFaces.indices).toEqual([5]);
  });

  it("lets go of a round face, and of one it had not read, at once", async () => {
    for (const face of [1, 0]) {
      const hook = idle(null);
      const { result, unmount } = hook;
      act(() => result.current.selectedFaces.click({ face, bodyFace: face }));
      if (face === 1)
        await waitFor(() =>
          expect(usePreselectStore.getState().clickedAnchorId).toBe("e2"),
        );
      rebuild(FACES, hook);
      expect(usePreselectStore.getState()).toMatchObject({
        clicked: null,
        lost: face === 1 ? null : "unread",
      });
      unmount();
    }
  });

  it("lets go of a face whose body is hidden", async () => {
    const { result } = idle(null);
    act(() => result.current.selectedFaces.click({ face: 0, bodyFace: 0 }));
    await waitFor(() =>
      expect(result.current.selectedFaces.selection.faces).toHaveLength(1),
    );
    act(() => usePartViewStore.setState({ pickHiddenFaces: new Set([1]) }));
    expect(result.current.selectedFaces.indices).toEqual([0]);
    act(() => usePartViewStore.setState({ pickHiddenFaces: new Set([0]) }));
    expect(result.current.selectedFaces.selection.faces).toEqual([]);
    expect(usePreselectStore.getState()).toMatchObject({
      clicked: null,
      lost: null,
    });
    act(() => usePartViewStore.setState({ pickHiddenFaces: new Set() }));
  });

  it("a saved plane's face stays lit under it, and seeds the next tool", async () => {
    const saved = { signature: flat, anchorId: "e2" };
    act(() => usePreselectStore.getState().rememberFaces([saved] as never));
    // The plane is selected; it made no face.
    const plane = idle("plane").result;
    await waitFor(() =>
      expect(plane.current.selectedFaces.selection.faces).toEqual([saved]),
    );
    expect(plane.current.selectedFaces.indices).toEqual([0]);
    // A feature that made faces lights those instead.
    const hole = idle("h").result;
    await waitFor(() => expect(hole.current.madeFaces).toBe("some"));
    expect(hole.current.selectedFaces.indices).toBeNull();
    expect(hole.current.selectedFaces.selection.faces).toEqual([]);
  });

  it("a feature lights the faces it made, and none when it has none", async () => {
    const hole = idle("h");
    expect(hole.result.current.selectedFaceIndices).toBeNull();
    expect(hole.result.current.madeFaces).toBe("not known");
    await waitFor(() =>
      expect(hole.result.current.selectedFaceIndices).toEqual([1]),
    );
    expect(hole.result.current.madeFaces).toBe("some");
    const none = idle("e2");
    await waitFor(() => expect(none.result.current.madeFaces).toBe("none"));
    expect(none.result.current.selectedFaceIndices).toBeNull();
    const untold = idle("e2", [{ ...FACES[0], feature_id: null }]);
    await waitFor(() => expect(untold.result.current.madeFaces).toBe("untold"));
  });
});
