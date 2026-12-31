import { act, fireEvent, renderHook } from "@testing-library/react";
import { createRef } from "react";
import { expect, it, vi } from "vitest";

import { publishGaugeField } from "../features/gaugeFields";
import { liveCancelRungs } from "../lib/modalGate";
import type { GaugeCell } from "./gaugeText";
import { useGaugeCell } from "./useGaugeCell";

it("takes an Escape typed before the open cell has rendered", () => {
  const write = vi.fn();
  publishGaugeField("depth", {
    text: "wall/2",
    error: null,
    hint: null,
    write,
  });
  const closeCommand = vi.fn();
  window.addEventListener("keydown", closeCommand);
  const cells = [{ field: "depth" } as GaugeCell];
  const grip = createRef<HTMLDivElement>();
  const { result, unmount } = renderHook(() =>
    useGaugeCell("depth", cells, grip),
  );
  // One act: nothing renders between the keys, as on a busy machine.
  act(() => {
    result.current.openCell(0);
    result.current.typeInCell("45", 0);
    fireEvent.keyDown(document.body, { key: "Escape" });
  });
  expect(write.mock.calls).toEqual([["45"], ["wall/2"]]);
  expect(closeCommand).not.toHaveBeenCalled();
  expect(result.current.typing).toBeNull();

  // With the cell closed, or gone with its gauge, the next one is the command's.
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(closeCommand).toHaveBeenCalledTimes(1);
  act(() => void result.current.openCell(0));
  unmount();
  expect(liveCancelRungs()).toEqual([]);
  window.removeEventListener("keydown", closeCommand);
});
