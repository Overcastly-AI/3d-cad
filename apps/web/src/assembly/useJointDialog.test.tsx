import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import type { MateResponse } from "../api/assemblies";
import * as api from "../api/assemblies";
import { useJointDialogStore } from "./jointDialogStore";
import { useJointDialog } from "./useJointDialog";

afterEach(() => vi.restoreAllMocks());

it("OK on a joint nobody touched closes it and writes nothing", () => {
  const update = vi.spyOn(api, "updateMate");
  const mate = {
    id: "m",
    mate: {
      type: "joint",
      motion: "slider",
      a: { instance_id: "a", kind: "circle_centre" },
      b: { instance_id: "b", kind: "circle_centre", flip: false },
      offset_mm: 12.3456,
      angle_deg: 33.333333333333336,
      limits: { lin_min_mm: 7.123456789012 },
      value: { rot_deg: null, lin_mm: 1 / 3 },
    },
  } as unknown as MateResponse;
  const client = new QueryClient();
  const { result } = renderHook(
    () =>
      useJointDialog({
        assemblyId: "x",
        docVersion: 1,
        unit: "in",
        mates: [mate],
        evaluateRequest: null,
        refreshGraph: () => Promise.resolve(),
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  act(() => result.current.openEdit(mate));
  expect(useJointDialogStore.getState().target).not.toBeNull();
  act(() => result.current.submit());
  expect(useJointDialogStore.getState().target).toBeNull();
  expect(update).not.toHaveBeenCalled();
});
