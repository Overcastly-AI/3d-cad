import { describe, expect, it } from "vitest";

import { unobstructedRect, type CameraSpacePoint } from "./fitFraming";
import {
  placeFit,
  type Framing,
  type Lens,
  type Placement,
} from "./fitPlacement";

const FOV = 40;
const HEIGHT = 700;

/** The view with both panels open: 264 px each, and cards of 320. */
function framing(width: number): Framing {
  const canvas = { x: 0, y: 0, width, height: HEIGHT };
  const rails = (w: number) => [
    { x: 8, y: 0, width: w, height: HEIGHT, side: "left" as const },
    {
      x: width - 8 - w,
      y: 0,
      width: w,
      height: HEIGHT,
      side: "right" as const,
    },
  ];
  return {
    canvas,
    free: unobstructedRect(canvas, rails(264)),
    panels: unobstructedRect(canvas, rails(264), 2),
    cards: unobstructedRect(canvas, rails(320), 2),
  };
}

/** A block's corners, `skew` nearer the eye at its right end. */
const block = (w: number, h: number, skew: number): CameraSpacePoint[] =>
  [-1, 1].flatMap((x) =>
    [-1, 1].map((y) => ({ a: (x * w) / 2, b: (y * h) / 2, c: x * skew })),
  );

const PERSPECTIVE: Lens = { kind: "perspective", fovDeg: FOV, fallback: 100 };
const PARALLEL: Lens = { kind: "orthographic", fallback: 1 };

function sides(
  corners: readonly CameraSpacePoint[],
  { size, right }: Placement,
  lens: Lens,
  width: number,
) {
  const k = HEIGHT / 2 / Math.tan((FOV * Math.PI) / 360);
  const xs = corners.map(
    ({ a, c }) =>
      width / 2 +
      (a - right) * (lens.kind === "orthographic" ? size : k / (size - c)),
  );
  return { left: Math.min(...xs), right: Math.max(...xs) };
}

describe.each([PERSPECTIVE, PARALLEL])("placeFit, $kind", (lens) => {
  const placed = (corners: CameraSpacePoint[], width: number, aside = true) => {
    const at = placeFit(corners, framing(width), lens, aside);
    const { left, right } = sides(corners, at, lens, width);
    return { left, right, width: right - left, at };
  };

  it("leaves a model that is clear of the cards where it was", () => {
    const tall = block(20, 80, 3);
    expect(placed(tall, 1440)).toEqual(placed(tall, 1440, false));
  });

  it("is clear of both cards for at most a twentieth of the size", () => {
    const wide = block(150, 40, 0);
    const was = placed(wide, 1920, false);
    const now = placed(wide, 1920);
    const { cards } = framing(1920);
    expect(was.left).toBeLessThan(cards.x);
    expect(now.left).toBeGreaterThanOrEqual(cards.x - 0.01);
    expect(now.right).toBeLessThanOrEqual(cards.x + cards.width + 0.01);
    expect(now.width).toBeGreaterThanOrEqual(was.width * 0.95 - 0.01);
  });

  it("is clear of the left card where there is no room for both", () => {
    for (const width of [1024, 1280]) {
      const wide = block(150, 40, 0);
      const was = placed(wide, width, false);
      const now = placed(wide, width);
      const { cards, panels } = framing(width);
      expect(now.left).toBeGreaterThanOrEqual(cards.x - 0.01);
      expect(now.right).toBeGreaterThan(cards.x + cards.width);
      expect(now.right).toBeLessThanOrEqual(panels.x + panels.width + 0.01);
      expect(now.width).toBeGreaterThanOrEqual(was.width * 0.95 - 0.01);
    }
  });

  it("keeps the size where a twentieth is not enough", () => {
    const wide = block(150, 40, 0);
    expect(placed(wide, 700)).toEqual(placed(wide, 700, false));
  });

  it("centers a sketch in what the panels leave", () => {
    const { left, right } = placed(block(150, 40, 0), 1280, false);
    expect((left + right) / 2).toBeCloseTo(640, 6);
  });
});
