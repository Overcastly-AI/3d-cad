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

/** A part's edge lines are drawn half outside it. */
const EDGE_PX = 1;

/** One screen axis, from the middle of the canvas and up or to the right. */
interface Span {
  from: number;
  to: number;
}

const across = (rect: Rect, canvas: Rect): Span => ({
  from: rect.x - canvas.width / 2 + EDGE_PX,
  to: rect.x + rect.width - canvas.width / 2 - EDGE_PX,
});
const upright = (rect: Rect, canvas: Rect): Span => ({
  from: canvas.height / 2 - rect.y - rect.height + EDGE_PX,
  to: canvas.height / 2 - rect.y - EDGE_PX,
});

/** A corner along one screen axis, and toward the eye. */
type Along = readonly { at: number; c: number }[];

/**
 * Size and target for `corners` (measured from the subject's centre). `aside`
 * off is a sketch's fit: centered in what the panels leave.
 *
 * Every corner is held inside by its OWN depth. The end of a long part seen
 * along its length is far nearer than its middle, so a move that centers the
 * middle can take the end out of the view, and where one corner touches the
 * top while a deeper one touches the bottom no move helps, only distance.
 *
 * At eye distance `d` a corner is `at - move` off the axis and a pixel is
 * `perPx * (d - c)` wide there, so `span` holds every corner for the moves
 * between `least` and `most` below. That `least <= most` is linear in `d`,
 * which gives the nearest distance at which some move holds them all.
 */
export function placeFit(
  corners: readonly CameraSpacePoint[],
  { canvas, free, panels, cards }: Framing,
  lens: Lens,
  aside: boolean,
): Placement {
  const parallel = lens.kind === "orthographic";
  const perPx = parallel
    ? 0
    : (2 * Math.tan((lens.fovDeg * Math.PI) / 360)) / canvas.height;
  const solved = parallel
    ? fitZoom(corners, free)
    : fitDistance(corners, canvas, free, lens.fovDeg);
  const worldPerPx = (size: number, c: number) =>
    parallel ? 1 / size : perPx * (size - c);
  const centered = (size: number) =>
    targetShift(canvas, free, {
      width: canvas.width * worldPerPx(size, 0),
      height: canvas.height * worldPerPx(size, 0),
    });
  if (corners.length === 0 || solved <= 0)
    return { size: lens.fallback, ...centered(lens.fallback), into: free };

  const acrossOf: Along = corners.map(({ a, c }) => ({ at: a, c }));
  const uprightOf: Along = corners.map(({ b, c }) => ({ at: b, c }));

  /** The largest size at which `span` can hold every corner. */
  const holds = (along: Along, { from, to }: Span): number => {
    // Without a perspective, a corner's depth has no say.
    const [k, deep] = parallel ? [1, 0] : [perPx, 1];
    const sum =
      Math.max(...along.map(({ at, c }) => at / k + to * c * deep)) +
      Math.max(...along.map(({ at, c }) => -at / k - from * c * deep));
    return parallel ? (to - from) / sum : sum / (to - from);
  };
  const smaller = parallel ? Math.min : Math.max;
  /** The move nearest to `wanted` that keeps every corner in `span`. */
  const into = (wanted: number, along: Along, span: Span, size: number) => {
    const least = Math.max(
      ...along.map(({ at, c }) => at - span.to * worldPerPx(size, c)),
    );
    const most = Math.min(
      ...along.map(({ at, c }) => at - span.from * worldPerPx(size, c)),
    );
    return Math.min(Math.max(wanted, least), most);
  };
  const widthAt = (size: number) => {
    const { right } = centered(size);
    const xs = corners.map(({ a, c }) => (a - right) / worldPerPx(size, c));
    return Math.max(...xs) - Math.min(...xs);
  };

  const tall = upright(free, canvas);
  const full = smaller(
    solved,
    holds(acrossOf, across(free, canvas)),
    holds(uprightOf, tall),
  );
  const inFree = (size: number): Placement => {
    const { right, up } = centered(size);
    return {
      size,
      right: into(right, acrossOf, across(free, canvas), size),
      up: into(up, uprightOf, tall, size),
      into: free,
    };
  };
  const plain = inFree(full);
  if (!aside) return plain;

  // Clear of a card on either side; or else of the left one and of the panel
  // that is on the right now.
  const besideLeft = {
    ...cards,
    width: panels.x + panels.width - cards.x,
  };
  const whole = widthAt(full);
  for (const rect of [cards, besideLeft]) {
    if (rect.width <= 2 * EDGE_PX) continue;
    const size = smaller(full, holds(acrossOf, across(rect, canvas)));
    if (size !== full && widthAt(size) < whole * (1 - MOST_SMALLER)) continue;
    const placed = inFree(size);
    const right = into(placed.right, acrossOf, across(rect, canvas), size);
    // Clear of them where it was: it stays in the middle of what is free.
    if (size === full && right === plain.right) return plain;
    return {
      ...placed,
      right,
      into: { ...free, x: rect.x, width: rect.width },
    };
  }
  return plain;
}
