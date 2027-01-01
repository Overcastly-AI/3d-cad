import { Box3, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { unobstructedRect, type CameraSpacePoint } from "./fitFraming";
import { nearPlane } from "./projection";
import { boxCornersInCameraAxes } from "./standoff";
import { upFor, VIEW_DIRECTIONS } from "./viewCommands";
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

/** A repeatable stream of numbers from 0 to 1 (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * NO FIT CUTS A PART OFF. A long part seen along its length has its near end at
 * a fraction of its middle's distance, which is where a move worked out for the
 * middle throws it out of the view.
 */
describe("every corner of the part is in view after a fit", () => {
  /** A real view: the command band and the view bar are not the same height. */
  const screen = (width: number, left: number, right: number): Framing => {
    const canvas = { x: 0, y: 0, width, height: 712 };
    const around = (l: number, r: number, gap: number) =>
      unobstructedRect(
        canvas,
        [
          { x: 8, y: 8, width: l, height: 420, side: "left" as const },
          {
            x: width - 8 - r,
            y: 8,
            width: r,
            height: 330,
            side: "right" as const,
          },
          {
            x: width / 2 - 170,
            y: 668,
            width: 340,
            height: 34,
          },
        ],
        gap,
      );
    return {
      canvas,
      free: around(left, right, 12),
      panels: around(left, right, 2),
      cards: around(320, 320, 2),
    };
  };

  const check = (
    size: readonly [number, number, number],
    towardEye: Vector3,
    frame: Framing,
    lens: Lens,
    aside: boolean,
    what: string,
  ) => {
    const box = new Box3(new Vector3(), new Vector3(...size));
    const center = box.getCenter(new Vector3());
    const dir = towardEye.clone().normalize();
    const right = new Vector3().crossVectors(upFor(dir), dir).normalize();
    const up = new Vector3().crossVectors(dir, right).normalize();
    const corners = boxCornersInCameraAxes(box, center, right, up, dir);
    const at = placeFit(corners, frame, lens, aside);
    const { canvas, free, panels, cards } = frame;
    const k = canvas.height / 2 / Math.tan((FOV * Math.PI) / 360);
    const screenOf = ({ a, b, c }: CameraSpacePoint) => {
      const scale = lens.kind === "orthographic" ? at.size : k / (at.size - c);
      return {
        x: canvas.width / 2 + (a - at.right) * scale,
        y: canvas.height / 2 - (b - at.up) * scale,
      };
    };
    const points = corners.map(screenOf);
    const xs = points.map(({ x }) => x);
    const ys = points.map(({ y }) => y);
    const inside =
      Math.min(...ys) >= free.y &&
      Math.max(...ys) <= free.y + free.height &&
      // Beside a card it may use the fit's margin, and never the panel's place.
      Math.min(...xs) >= Math.min(free.x, cards.x) &&
      Math.max(...xs) <= panels.x + panels.width &&
      Math.min(...xs) >= at.into.x &&
      Math.max(...xs) <= at.into.x + at.into.width;
    if (!inside)
      throw new Error(
        `${what}: x ${Math.min(...xs)}..${Math.max(...xs)}, y ${Math.min(...ys)}..${Math.max(...ys)} in ${JSON.stringify(at.into)}`,
      );
    if (lens.kind === "orthographic") return;
    const eye = center
      .clone()
      .addScaledVector(right, at.right)
      .addScaledVector(up, at.up)
      .addScaledVector(dir, at.size);
    const near = nearPlane(box.min.distanceTo(box.max) / 100, box, eye);
    const front = at.size - Math.max(...corners.map(({ c }) => c));
    if (!(near < front)) throw new Error(`${what}: cut at ${near} of ${front}`);
  };

  const STANDARD = Object.values(VIEW_DIRECTIONS).map(
    (one) => new Vector3(...one),
  );

  it.each([
    [300, 25, 25],
    [2400, 90, 45],
    [1000, 40, 40],
    [2000, 5, 5],
    [20000, 50, 50],
  ] as const)("a bar of %s x %s x %s, end-on", (...size) => {
    for (const lens of [PERSPECTIVE, PARALLEL])
      for (const width of [1280, 1920])
        check(
          size,
          new Vector3(1, 0, 0),
          screen(width, 264, 264),
          lens,
          true,
          `${lens.kind} ${width}`,
        );
  });

  it("any box, from any side, on any screen", () => {
    const next = numbers(20270101);
    const between = (a: number, b: number) => a + (b - a) * next();
    for (let i = 0; i < 6000; i += 1) {
      const longest = Math.exp(between(Math.log(1), Math.log(20_000)));
      const thin = () => longest / Math.exp(between(0, Math.log(400)));
      const size = [thin(), thin(), thin()] as [number, number, number];
      size[Math.floor(next() * 3)] = longest;
      const width = Math.round(between(800, 1920));
      const open = () => (next() < 0.7 ? 264 : 0);
      const frame = screen(width, open(), open());
      const random = new Vector3(
        between(-1, 1),
        between(-1, 1),
        between(-1, 1),
      );
      const aside = next() < 0.8;
      for (const dir of [
        ...STANDARD,
        ...STANDARD.map((one) => one.clone().negate()),
        random,
      ])
        for (const lens of [PERSPECTIVE, PARALLEL])
          check(
            size,
            dir,
            frame,
            lens,
            aside,
            `#${i} ${size.map((s) => s.toFixed(2)).join("x")} from ${dir.toArray().join()} at ${width}, ${lens.kind}`,
          );
    }
  });
});
