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

it("gives the keyboard to the cell Tab opened, not to the one it left", () => {
  const cells = ["diameter", "depth"].map((field) => {
    publishGaugeField(field, {
      text: "8",
      error: null,
      hint: null,
      write: vi.fn(),
    });
    return { field } as GaugeCell;
  });
  const [first, second] = ["first", "second"].map((name) => {
    const input = document.createElement("input");
    input.name = name;
    document.body.append(input);
    return input;
  }) as [HTMLInputElement, HTMLInputElement];
  const grip = createRef<HTMLDivElement>();
  const { result, unmount } = renderHook(() =>
    useGaugeCell("hole", cells, grip),
  );
  act(() => {
    result.current.openCell(0);
    result.current.attachCell(first, 0);
  });
  expect(first).toHaveFocus();
  act(() => {
    result.current.openCell(1);
    // The old cell commits once more, then goes, before the new one is there.
    result.current.attachCell(first, 0);
    first.remove();
    result.current.leaveCell(0);
    result.current.attachCell(second, 1);
  });
  expect(second).toHaveFocus();
  expect(second).toHaveValue("8");
  expect(result.current.typing?.cell).toBe(1);
  unmount();
  second.remove();
});
