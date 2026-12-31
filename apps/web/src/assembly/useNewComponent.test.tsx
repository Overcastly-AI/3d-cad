/** New component: one part for one press, opened where it was placed. */
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as api from "../api/assemblies";
import { useNewComponent } from "./useNewComponent";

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

function setUp(shown: api.AssemblyGraphResponse | undefined) {
  const refreshGraph = vi.fn(() => Promise.resolve());
  const onError = vi.fn();
  const hook = renderHook(() =>
    useNewComponent({ assemblyId: "a", graph: shown, refreshGraph, onError }),
  );
  return { hook, refreshGraph, onError };
}

beforeEach(() => vi.resetAllMocks());

describe("useNewComponent", () => {
  it("makes one part for a double press and opens it in place", async () => {
    create.mockResolvedValue(made("new", 4));
    const { hook, refreshGraph } = setUp(graph(3, "old"));
    act(() => {
      hook.result.current.make();
      hook.result.current.make();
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
    act(() => hook.result.current.make());
    await waitFor(() => expect(hook.result.current.making).toBe(false));
    expect(onError).toHaveBeenLastCalledWith(expect.any(String));
    expect(editInPlace).not.toHaveBeenCalled();

    read.mockResolvedValue(graph(4, "old", "new"));
    create.mockRejectedValue(new api.StaleAssemblyVersionError("stale"));
    act(() => hook.result.current.make());
    await waitFor(() =>
      expect(editInPlace).toHaveBeenCalledWith("part-new", "new"),
    );
  });

  it("waits for the assembly to be read", () => {
    const { hook } = setUp(undefined);
    act(() => hook.result.current.make());
    expect(create).not.toHaveBeenCalled();
  });
});
