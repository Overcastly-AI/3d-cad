import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as api from "../api/assemblies";
import {
  type InstanceResponse,
  StaleAssemblyVersionError,
} from "../api/assemblies";
import { forgetInMemory } from "../api/ownWrites";
import { copyBlocker, useCopyComponent } from "./useCopyComponent";

const copyMock = vi.spyOn(api, "copyInstance");

const graphMock = vi.spyOn(api, "fetchAssemblyGraph");
const graph = (doc_version: number, ...instances: InstanceResponse[]) =>
  ({ doc_version, instances }) as api.AssemblyGraphResponse;

const source = {
  id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  name: "Hole plate <1>",
  ref_document_id: "plate",
  grounded: true,
  placement: {
    position: { x: 5, y: 0, z: 0 },
    orientation: { w: 1, x: 0, y: 0, z: 0 },
  },
} as InstanceResponse;
const copied = {
  id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
  name: "Hole plate <3>",
  ref_document_id: "plate",
  grounded: false,
  placement: {
    position: { x: 25, y: 0, z: 0 },
    orientation: { w: 1, x: 0, y: 0, z: 0 },
  },
} as InstanceResponse;

const SHOWN = [source];

function setup() {
  graphMock.mockResolvedValue(graph(9, source));
  const refreshGraph = vi.fn(() => Promise.resolve());
  const onError = vi.fn();
  const hook = renderHook(() =>
    useCopyComponent({
      assemblyId: "asm",
      docVersion: 7,
      instances: SHOWN,
      refreshGraph,
      onError,
    }),
  );
  return { hook, refreshGraph, onError };
}

afterEach(() => {
  copyMock.mockReset();
  sessionStorage.clear();
  forgetInMemory();
});

describe("copyBlocker", () => {
  it("needs a selection, and offers a grounded one", () => {
    expect(copyBlocker(null, false)).toMatch(/Select a component/);
    expect(copyBlocker(source, false)).toBeNull();
    expect(copyBlocker(source, true)).toMatch(/Waiting/);
  });
});

describe("useCopyComponent", () => {
  it("sends ONE copy at the current version and resolves to the copy once the graph has it", async () => {
    copyMock.mockResolvedValue({ doc_version: 8, instance: copied });
    const { hook, refreshGraph } = setup();

    let result: InstanceResponse | null = null;
    await act(async () => {
      const first = hook.result.current.copy(source.id);
      // A held chord: the repeat lands before the first write settles.
      const repeat = hook.result.current.copy(source.id);
      result = await first;
      expect(await repeat).toBeNull();
    });

    expect(copyMock).toHaveBeenCalledOnce();
    expect(copyMock).toHaveBeenCalledWith("asm", source.id, {
      expected_version: 7,
    });
    expect(refreshGraph).toHaveBeenCalledOnce();
    expect(result).toEqual(copied);
    expect(hook.result.current.copying).toBe(false);
  });

  it("goes on from the newest version when another window was first", async () => {
    copyMock
      .mockRejectedValueOnce(new StaleAssemblyVersionError("graph moved on"))
      .mockResolvedValueOnce({ doc_version: 10, instance: copied });
    const { hook, onError } = setup();
    await act(async () => {
      expect(await hook.result.current.copy(source.id)).toEqual(copied);
    });
    expect(
      copyMock.mock.calls.map(([, , body]) => body.expected_version),
    ).toEqual([7, 9]);
    expect(onError).toHaveBeenLastCalledWith(null);
  });

  it("takes the copy that is there when only the reply was lost", async () => {
    copyMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const { hook, onError } = setup();
    graphMock.mockResolvedValue(graph(8, source, copied));
    await act(async () => {
      expect(await hook.result.current.copy(source.id)).toEqual(copied);
    });
    expect(copyMock).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenLastCalledWith(null);
  });

  it("asks when it cannot tell, and copies on the next press", async () => {
    copyMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { hook, onError } = setup();
    // Added as 8, and undone in another window as 9.
    await act(async () => {
      expect(await hook.result.current.copy(source.id)).toBeNull();
    });
    expect(copyMock).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenLastCalledWith(
      expect.stringContaining("may have been added already"),
    );
    copyMock.mockResolvedValue({ doc_version: 10, instance: copied });
    await act(async () => {
      expect(await hook.result.current.copy(source.id)).toEqual(copied);
    });
  });

  it("refused again, it resyncs the graph and says so", async () => {
    copyMock.mockImplementation(() =>
      Promise.reject(new StaleAssemblyVersionError("graph moved on")),
    );
    const { hook, refreshGraph, onError } = setup();

    let result: InstanceResponse | null = copied;
    await act(async () => {
      result = await hook.result.current.copy(source.id);
    });

    expect(result).toBeNull();
    expect(refreshGraph).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenLastCalledWith("graph moved on");
  });
});
