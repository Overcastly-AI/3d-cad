import { afterEach, expect, it, vi } from "vitest";

import { useRenderOpen } from "../viewport/render/renderOpen";
import { closeOutput, isOutputChord, renderView, useOutput } from "./output";

afterEach(() => {
  closeOutput();
  vi.unstubAllGlobals();
});

const press = (over: Partial<KeyboardEvent>) =>
  isOutputChord({
    key: "e",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...over,
  } as KeyboardEvent);

it("is Ctrl+E, and Cmd+E on a Mac, where Ctrl+E is the end of the line", () => {
  expect(press({ ctrlKey: true })).toBe(true);
  expect(press({ metaKey: true })).toBe(false);
  expect(press({ ctrlKey: true, altKey: true })).toBe(false);
  vi.stubGlobal("navigator", { platform: "MacIntel", userAgent: "" });
  expect(press({ metaKey: true })).toBe(true);
  expect(press({ ctrlKey: true })).toBe(false);
});

it("starts a picture with its drawer, and closes them together", () => {
  renderView();
  expect(useOutput.getState().open).toBe(true);
  expect(useRenderOpen.getState().open).toBe(true);
  closeOutput();
  expect(useOutput.getState().open).toBe(false);
  expect(useRenderOpen.getState().open).toBe(false);
});
