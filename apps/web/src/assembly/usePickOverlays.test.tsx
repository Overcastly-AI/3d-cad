/**
 * An assembly's pick data is offered only for the solve on screen: while a new
 * one is awaited the old meshes stay up, and their faces are numbered otherwise.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import * as measure from "../api/measure";
import { usePickOverlays } from "./pickOverlays";

afterEach(() => vi.restoreAllMocks());

const instance = {
  id: "i1",
  name: "Plate <1>",
  ref_document_id: "p1",
  ref_document_kind: "part",
};

function params(partStamp: string, solved: boolean) {
  return {
    active: true,
    assemblyId: "a",
    docVersion: 1,
    partStamp,
    solved,
    partTrees: new Map([["p1", { part_id: "p1", features: [] }]]),
    instances: [instance],
    nested: new Map(),
    nestedStamp: "",
  } as unknown as Parameters<typeof usePickOverlays>[0];
}

it("offers nothing until the edited part's new mesh is the one drawn", async () => {
  let asked = 0;
  vi.spyOn(measure, "fetchOverlay").mockImplementation(async () => {
    asked += 1;
    return { faces: [{ index: asked }], edges: [], vertices: [] } as never;
  });
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result, rerender } = renderHook(usePickOverlays, {
    wrapper,
    initialProps: params("p1@1", true),
  });
  const faces = () => result.current.byInstance.get("i1")?.faces;
  await waitFor(() => expect(faces()).toEqual([{ index: 1 }]));

  // The part was edited: `doc_version` stays, its tree does not.
  rerender(params("p1@2", false));
  await waitFor(() => expect(asked).toBe(2));
  expect(faces()).toBeUndefined();
  expect(result.current.loading).toBe(true);

  rerender(params("p1@2", true));
  await waitFor(() => expect(faces()).toEqual([{ index: 2 }]));
});
