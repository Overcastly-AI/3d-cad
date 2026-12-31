/**
 * Auto steps down to shaded on a machine too slow to orbit in realistic, and
 * only there. Frames are drawn on demand, so the time between two of them is
 * mostly the user's.
 */
import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePreferencesStore } from "../../settings/preferences";

let drawFrame: (state: unknown) => void = () => undefined;
const gl = {
  getContext: () => ({
    getExtension: () => null,
    getParameter: () => "ANGLE (NVIDIA, GeForce RTX 3060)",
    RENDERER: 1,
  }),
  domElement: document.createElement("canvas"),
};
vi.mock("@react-three/fiber", () => ({
  useFrame: (callback: typeof drawFrame) => {
    drawFrame = callback;
  },
  useThree: (pick: (state: unknown) => unknown) =>
    pick({ gl, invalidate: () => undefined }),
}));

const { DisplayStyleWatch, useGraphics } = await import("./displayStyle");

/** A display that takes *cost* ms over a frame. */
let cost = 16;
const later: { at: number; run: () => void }[] = [];
let now = 0;
const passTo = (time: number) => {
  while (later[0] !== undefined && later[0].at <= time) {
    const next = later.shift()!;
    now = next.at;
    next.run();
  }
  now = time;
};
/** Draw *count* frames, one asked for every *every* ms. */
const draw = (count: number, every: number) => {
  for (let i = 0; i < count; i += 1) {
    drawFrame({ gl });
    passTo(now + every);
  }
};

beforeEach(() => {
  now = 0;
  later.length = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (run: () => void) =>
    later.push({ at: now + cost, run }),
  );
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  usePreferencesStore.setState({ display_style: "auto" });
  useGraphics.setState({ known: true, limit: null });
  render(<DisplayStyleWatch />);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Auto", () => {
  it("stays realistic on a fast card, however few frames are asked for", () => {
    cost = 16;
    draw(60, 100);
    draw(60, 350);
    expect(useGraphics.getState().limit).toBeNull();
  });

  it("steps down when frames take too long", () => {
    cost = 90;
    draw(30, 90);
    expect(useGraphics.getState().limit).toBe("slow");
  });

  it("steps down below 2.5 frames a second, within a few of them", () => {
    cost = 600;
    draw(7, 600);
    expect(useGraphics.getState().limit).toBe("slow");
  });

  it("does not take a hidden page for a slow one", () => {
    cost = 60_000;
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    draw(30, 60_000);
    expect(useGraphics.getState().limit).toBeNull();
  });
});
