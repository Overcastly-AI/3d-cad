/**
 * WHERE A FIT PUTS THE MODEL: as large as the panels at rest allow, then moved
 * sideways so that a tool's card, wider than the panel it opens over, will not
 * cover it. All of it is decided at fit time: a view that moved when a tool
 * opened would take the target from under the pointer.
 *
 * Only where moving is not enough is the model made smaller, by `MOST_SMALLER`
 * at most. Where even that leaves a card over it, the left card, where most
 * tools open, is the one that stays clear.
 */
import {
  fitDistance,
  fitZoom,
  targetShift,
  type CameraSpacePoint,
  type Rect,
} from "./fitFraming";

/** Most a model gives up of its size on screen to be clear of the cards. */
const MOST_SMALLER = 0.05;
/** Far enough to look for that size: a deep model's outline shrinks slowly. */
const SMALLEST_SCALE = 0.8;

export interface Framing {
  canvas: Rect;
  /** What a fit fills: the panels at rest left out, and a margin. */
  free: Rect;
  /** Up to the panels themselves, without the margin. */
  panels: Rect;
  /** Up to where a tool's card stands, open or not. */
  cards: Rect;
}

/** `fallback` is the size with nothing to frame. */
export type Lens =
  | { kind: "perspective"; fovDeg: number; fallback: number }
  | { kind: "orthographic"; fallback: number };

export interface Placement {
  /** A distance under a perspective lens, a zoom under a parallel one. */
  size: number;
  /** Where the orbit target moves, in world units on the camera's own axes. */
  right: number;
  up: number;
  /** What the model was placed in: `free`, or beside the cards. */
  into: Rect;
}

/** The moves of the target that keep every corner between a rect's sides. */
function movesInto(
  rect: Rect,
  canvas: Rect,
  corners: readonly CameraSpacePoint[],
  worldPerPx: (c: number) => number,
): { least: number; most: number } {
  const left = rect.x - canvas.width / 2;
  const right = left + rect.width;
  let least = -Infinity;
  let most = Infinity;
  for (const { a, c } of corners) {
    least = Math.max(least, a - right * worldPerPx(c));
    most = Math.min(most, a - left * worldPerPx(c));
  }
  return { least, most };
}

/**
 * Size and target for `corners` (measured from the subject's centre). `aside`
 * off is a sketch's fit: centered in what the panels leave.
 */
export function placeFit(
  corners: readonly CameraSpacePoint[],
  { canvas, free, panels, cards }: Framing,
  lens: Lens,
  aside: boolean,
): Placement {
  const parallel = lens.kind === "orthographic";
  const tan = parallel ? 0 : Math.tan((lens.fovDeg * Math.PI) / 360);
  const solved = parallel
    ? fitZoom(corners, free)
    : fitDistance(corners, canvas, free, lens.fovDeg);
  const full = solved > 0 ? solved : lens.fallback;
  const nearest = Math.max(0, ...corners.map(({ c }) => c));

  const at = (scale: number) => {
    // Scaled at the nearest corner; the ones behind it shrink less.
    const size = parallel ? full * scale : nearest + (full - nearest) / scale;
    const worldPerPx = (c: number) =>
      parallel ? 1 / size : (2 * tan * (size - c)) / canvas.height;
    const shift = targetShift(canvas, free, {
      width: canvas.width * worldPerPx(0),
      height: canvas.height * worldPerPx(0),
    });
    const xs = corners.map(({ a, c }) => (a - shift.right) / worldPerPx(c));
    return {
      size,
      ...shift,
      width: Math.max(...xs) - Math.min(...xs),
      into: (rect: Rect) => movesInto(rect, canvas, corners, worldPerPx),
    };
  };
  const { size, right, up, width: whole } = at(1);
  if (!aside || corners.length === 0 || solved <= 0) {
    return { size, right, up, into: free };
  }

  // Clear of a card on either side; or else of the left one and of the panel
  // that is on the right now.
  const besideLeft = {
    ...cards,
    width: panels.x + panels.width - cards.x,
  };
  for (const rect of [cards, besideLeft]) {
    const fits = (scale: number) => {
      const { least, most } = at(scale).into(rect);
      return least <= most;
    };
    let scale = 1;
    if (!fits(1)) {
      let small = SMALLEST_SCALE;
      if (!fits(small)) continue;
      for (let i = 0; i < 16; i += 1) {
        const middle = (small + scale) / 2;
        if (fits(middle)) small = middle;
        else scale = middle;
      }
      scale = small;
      if (at(scale).width < whole * (1 - MOST_SMALLER)) continue;
    }
    const placed = at(scale);
    const { least, most } = placed.into(rect);
    const moved = Math.min(Math.max(placed.right, least), most);
    const stays = scale === 1 && moved === placed.right;
    return {
      size: placed.size,
      right: moved,
      up: placed.up,
      into: stays ? free : { ...free, x: rect.x, width: rect.width },
    };
  }
  return { size, right, up, into: free };
}
