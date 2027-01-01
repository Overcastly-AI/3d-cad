/** A component started on a face opens with a sketch there, once. */
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { askFirstSketch, useFirstSketch } from "./firstSketch";

it("starts one sketch, on the new part only, once its features are read", () => {
  const start = vi.fn();
  askFirstSketch("plate");
  renderHook(() => useFirstSketch("bracket", true, start));
  const { rerender } = renderHook(
    ({ empty }) => useFirstSketch("plate", empty, start),
    { initialProps: { empty: false } },
  );
  expect(start).not.toHaveBeenCalled();
  rerender({ empty: true });
  expect(start).toHaveBeenCalledExactlyOnceWith({ kind: "origin", base: "XY" });
  renderHook(() => useFirstSketch("plate", true, start));
  expect(start).toHaveBeenCalledTimes(1);
});
