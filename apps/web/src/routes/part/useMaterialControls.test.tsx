// @vitest-environment jsdom
/** Two windows on one part keep each other's materials. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  type MaterialAssignment,
  updatePartMaterials,
} from "../../api/materials";
import { fetchPart, type PartResponse } from "../../api/parts";
import { withDefaultMaterial } from "../../features/materials";
import { useMaterialControls } from "./useMaterialControls";

vi.mock("../../api/materials");
vi.mock("../../api/parts");

const OAK = { base_feature_id: "b", material: "white_oak" as const };
const NONE: MaterialAssignment = { default_material: null, bodies: [] };
const WITH_OAK: MaterialAssignment = { default_material: null, bodies: [OAK] };

let server: { tree_version: number; materials: MaterialAssignment };
/** What another window stores between this one's read and its write. */
let meanwhile: MaterialAssignment | null;

beforeEach(() => {
  vi.clearAllMocks();
  server = { tree_version: 1, materials: NONE };
  meanwhile = null;
  vi.mocked(fetchPart).mockImplementation(
    async () => ({ ...server }) as unknown as PartResponse,
  );
  vi.mocked(updatePartMaterials).mockImplementation(
    async (_id, next, expected) => {
      if (meanwhile !== null) {
        server = { tree_version: expected + 1, materials: meanwhile };
        meanwhile = null;
      }
      if (expected !== server.tree_version) throw new Error("stale");
      server = { tree_version: expected + 1, materials: next };
      return server as unknown as PartResponse;
    },
  );
});
afterEach(cleanup);

/** Steel for the whole part, from a window that read the part at version 1. */
async function chooseSteel(): Promise<boolean> {
  const queryClient = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const params = {
    partId: "part",
    queryClient,
    part: { data: { tree_version: 1, materials: NONE } },
    evaluation: { data: undefined },
    bodies: [],
  } as unknown as Parameters<typeof useMaterialControls>[0];
  const { result } = renderHook(() => useMaterialControls(params), { wrapper });
  let stored = false;
  await act(async () => {
    stored = await result.current.materialControls.assign((now) =>
      withDefaultMaterial(now, "steel_1018"),
    );
  });
  return stored;
}

it("keeps a material stored before the write, where nothing conflicts", async () => {
  server = { tree_version: 2, materials: WITH_OAK };
  expect(await chooseSteel()).toBe(true);
  expect(updatePartMaterials).toHaveBeenCalledOnce();
  expect(server.materials).toEqual({
    default_material: "steel_1018",
    bodies: [OAK],
  });
});

it("keeps one stored while it was writing", async () => {
  meanwhile = WITH_OAK;
  expect(await chooseSteel()).toBe(true);
  expect(updatePartMaterials).toHaveBeenCalledTimes(2);
  expect(server.materials).toEqual({
    default_material: "steel_1018",
    bodies: [OAK],
  });
});

it("writes nothing, and says so, when the part is that already", async () => {
  server.materials = { default_material: "steel_1018", bodies: [] };
  expect(await chooseSteel()).toBe(false);
  expect(updatePartMaterials).not.toHaveBeenCalled();
});

it("replaces no material the window had not shown", async () => {
  server = {
    tree_version: 2,
    materials: { default_material: "white_oak", bodies: [] },
  };
  expect(await chooseSteel()).toBe(false);
  expect(updatePartMaterials).not.toHaveBeenCalled();
});

it("counts a save whose reply was lost once", async () => {
  vi.mocked(updatePartMaterials).mockImplementationOnce(
    async (_id, next, expected) => {
      server = { tree_version: expected + 1, materials: next };
      throw new TypeError("Failed to fetch");
    },
  );
  expect(await chooseSteel()).toBe(true);
  expect(updatePartMaterials).toHaveBeenCalledOnce();
});
