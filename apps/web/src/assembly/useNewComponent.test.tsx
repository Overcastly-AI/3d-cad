/** New component: one part for one press, opened where it was placed. */
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as api from "../api/assemblies";
import type { PlanarFaceSignature } from "../api/partTypes";
import { usePatternPickStore } from "./patternStore";
import { startOn, useNewComponent } from "./useNewComponent";

const editInPlace = vi.fn();
vi.mock("./InContextIssues", () => ({ useEditInPlace: () => editInPlace }));

const create = vi.spyOn(api, "createComponent");
const read = vi.spyOn(api, "fetchAssemblyGraph");

const component = (id: string) =>
  ({ id, name: `${id} <1>`, ref_document_id: `part-${id}` }) as never;
const graph = (doc_version: number, ...ids: string[]) =>
  ({
    doc_version,
    instances: ids.map(component),
    own_parts: ids.map((id) => ({ id: `part-${id}`, name: id })),
  }) as unknown as api.AssemblyGraphResponse;
const made = (id: string, doc_version: number) =>
  ({ instance: component(id), doc_version }) as never;

const AT = (x: number) => ({
  position: { x, y: 0, z: 0 },
  orientation: { x: 0, y: 0, z: 0, w: 1 },
});
const drawn = (id: string, more: object = {}) => ({
  instance_id: id,
  part_mesh_glb_id: "mesh",
  placement: AT(100),
  ...more,
});
/** The bracket's upright. */
const FACE = {
  surface: "plane",
  area_mm2: 9,
} as unknown as PlanarFaceSignature;

function setUp(
  shown: api.AssemblyGraphResponse | undefined,
  ...rows: object[]
) {
  const evaluation = {
    instances: rows,
  } as unknown as api.EvaluateAssemblyResult;
  const refreshGraph = vi.fn(() => Promise.resolve());
  const onError = vi.fn();
  const hook = renderHook(() =>
    useNewComponent({
      assemblyId: "a",
      graph: shown,
      evaluation,
      refreshGraph,
      onError,
    }),
  );
  return { hook, refreshGraph, onError };
}

beforeEach(() => {
  vi.resetAllMocks();
  usePatternPickStore.getState().clear();
});

describe("useNewComponent", () => {
  it("makes one part for a double press and opens it in place", async () => {
    create.mockResolvedValue(made("new", 4));
    const { hook, refreshGraph } = setUp(graph(3, "old"));
    act(() => {
      hook.result.current.start();
      hook.result.current.start();
    });
    expect(hook.result.current.making).toBe(true);
    await waitFor(() =>
      expect(editInPlace).toHaveBeenCalledWith("part-new", "new"),
    );
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.slice(0, 2)).toEqual(["a", 3]);
    expect(refreshGraph).toHaveBeenCalled();
  });

  it("opens what was made when only the reply was lost", async () => {
    create.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { hook, onError } = setUp(graph(3, "old"));
    act(() => hook.result.current.start());
    await waitFor(() => expect(hook.result.current.making).toBe(false));
    expect(onError).toHaveBeenLastCalledWith(expect.any(String));
    expect(editInPlace).not.toHaveBeenCalled();

    read.mockResolvedValue(graph(4, "old", "new"));
    create.mockRejectedValue(new api.StaleAssemblyVersionError("stale"));
    act(() => hook.result.current.start());
    await waitFor(() =>
      expect(editInPlace).toHaveBeenCalledWith("part-new", "new"),
    );
  });

  it("waits for the assembly to be read", () => {
    const { hook } = setUp(undefined);
    act(() => hook.result.current.start());
    expect(create).not.toHaveBeenCalled();
  });

  it("asks for a face once something is drawn, and starts there", async () => {
    create.mockResolvedValue(made("new", 4));
    const { hook } = setUp(graph(3, "old"), drawn("old"));
    act(() => hook.result.current.start());
    expect(hook.result.current.asking).toBe(true);
    expect(create).not.toHaveBeenCalled();
    act(() => usePatternPickStore.getState().pickFace("old", FACE));
    await waitFor(() => expect(editInPlace).toHaveBeenCalled());
    expect(create.mock.calls[0]?.[2]).toEqual({
      face: { kind: "face", instance_id: "old", signature: FACE },
      host_placement: AT(100),
    });
    expect(hook.result.current.asking).toBe(false);
  });

  it("starts at the origin when told to, and not at all when dropped", async () => {
    create.mockResolvedValue(made("new", 4));
    const { hook } = setUp(graph(3, "old"), drawn("old"));
    act(() => hook.result.current.start());
    act(() => hook.result.current.start());
    expect(hook.result.current.asking).toBe(false);
    expect(create).not.toHaveBeenCalled();
    act(() => hook.result.current.start());
    act(() => hook.result.current.command.ok?.());
    await waitFor(() => expect(editInPlace).toHaveBeenCalled());
    expect(create.mock.calls[0]?.[2]).toBeUndefined();
  });

  it("keeps asking after a face of a pattern's copy, and says why", () => {
    const { hook, onError } = setUp(
      graph(3, "old"),
      drawn("old"),
      drawn("copy", { pattern: {} }),
    );
    act(() => hook.result.current.start());
    act(() => usePatternPickStore.getState().pickFace("copy", FACE));
    expect(onError).toHaveBeenLastCalledWith(expect.stringMatching(/original/));
    expect(hook.result.current.asking).toBe(true);
    expect(create).not.toHaveBeenCalled();
  });

  it("does not start on a face that is gone", () => {
    const gone = { instanceId: "x", signature: FACE };
    expect(startOn(gone, undefined)).toHaveProperty("refused");
  });
});
