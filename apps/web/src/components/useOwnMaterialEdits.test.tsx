// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import {
  fetchOwnMaterials,
  updateOwnMaterial,
  type UserMaterial,
} from "../api/ownMaterials";
import { fieldsOf } from "../features/ownMaterials";
import { useOwnMaterialEdits } from "./useOwnMaterialEdits";

vi.mock("../api/ownMaterials");

it("tells of another window's change, then saves against its version", async () => {
  const mine: UserMaterial = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Mill plate",
    density_text: "2.81",
    density_unit: "g/cm3",
    density_kg_m3: 2810,
    look: "steel_machined",
    source_text: "",
    version: 1,
    updated_at: "",
  };
  const theirs = { ...mine, name: "Plate", version: 2 };
  const stale = Object.assign(new Error("Open it again."), {
    name: "StaleMaterialVersionError",
  });
  vi.mocked(updateOwnMaterial)
    .mockRejectedValueOnce(stale)
    .mockResolvedValueOnce({ ...theirs, version: 3 });
  vi.mocked(fetchOwnMaterials).mockResolvedValue([theirs]);
  const client = new QueryClient();
  const { result } = renderHook(() => useOwnMaterialEdits(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  const typed = { ...fieldsOf(mine), density_text: "2.9" };
  act(() => result.current.open({ start: fieldsOf(mine), editing: mine }));

  let why: string | null = null;
  await act(async () => {
    why = await result.current.save(typed, vi.fn());
  });
  expect(why).toContain("its name is now Plate");
  expect(result.current.form?.editing).toEqual(theirs);

  await act(async () => {
    why = await result.current.save(typed, vi.fn());
  });
  expect(why).toBeNull();
  expect(updateOwnMaterial).toHaveBeenLastCalledWith(theirs, typed);
  expect(result.current.form).toBeNull();
});
