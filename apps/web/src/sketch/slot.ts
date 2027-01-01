/**
 * The slot, pure: what the Slot tool draws, and what holds it together.
 *
 * Center to center, as Fusion's Center to Center Slot and SolidWorks' Straight
 * Slot do: first center, second center, then the width. It is ordinary sketch
 * geometry: a construction center line, two sides and two end arcs.
 *
 * Those are 22 degrees of freedom. Each tangent joint takes 3 (the ends meet,
 * and run on smoothly), the center line's two ends 2 each and the equal arcs 1,
 * which leaves 5: where it is (2), its angle, its length and its width. So the
 * sides being parallel is a result, and stating it would over-constrain.
 */
import type { SketchConstraint } from "./constraints";
import type { Point2D } from "./plane";
import type { SketchEntity } from "./tools";

/** How many entities a slot is. */
export const SLOT_ENTITIES = 5;

/** Which entity is which, in emission order (the loop runs CCW). */
export const SLOT = { center: 0, right: 1, far: 2, left: 3, near: 4 } as const;

/** The unit normal to the left of `from` -> `to`; null for no length. */
function leftOf(from: Point2D, to: Point2D): Point2D | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  return length < 1e-9 ? null : { x: -dy / length, y: dx / length };
}

const shifted = (p: Point2D, by: Point2D, scale: number): Point2D => ({
  x: p.x + by.x * scale,
  y: p.y + by.y * scale,
});

/** The signed distance of `at` from the center line, left positive. */
function offCenter(from: Point2D, to: Point2D, at: Point2D): number {
  const left = leftOf(from, to);
  if (left === null) return 0;
  return (at.x - from.x) * left.x + (at.y - from.y) * left.y;
}

/** The width of the slot whose side runs through `at`. */
export const slotWidthAt = (from: Point2D, to: Point2D, at: Point2D): number =>
  2 * Math.abs(offCenter(from, to, at));

/** A point on the side of a `width` slot, on the side `at` is, beside `to`. */
export function slotSidePoint(
  from: Point2D,
  to: Point2D,
  at: Point2D,
  width: number,
): Point2D {
  const left = leftOf(from, to) ?? { x: 0, y: 1 };
  const side = offCenter(from, to, at) < 0 ? -1 : 1;
  return shifted(to, left, (side * width) / 2);
}

/** The slot's five entities; none for a slot with no length or no width. */
export function slotEntities(
  from: Point2D,
  to: Point2D,
  width: number,
  idAt: (offset: number) => string,
): SketchEntity[] {
  const left = leftOf(from, to);
  if (left === null || !(width > 1e-9)) return [];
  const half = width / 2;
  const nearRight = shifted(from, left, -half);
  const nearLeft = shifted(from, left, half);
  const farRight = shifted(to, left, -half);
  const farLeft = shifted(to, left, half);
  const line = (
    offset: number,
    start: Point2D,
    end: Point2D,
    construction = false,
  ): SketchEntity => ({
    id: idAt(offset),
    kind: "line",
    start,
    end,
    construction,
  });
  const arc = (
    offset: number,
    center: Point2D,
    start: Point2D,
    end: Point2D,
  ): SketchEntity => ({
    id: idAt(offset),
    kind: "arc",
    center,
    start,
    end,
    construction: false,
  });
  return [
    line(SLOT.center, from, to, true),
    line(SLOT.right, nearRight, farRight),
    arc(SLOT.far, to, farRight, farLeft),
    line(SLOT.left, farLeft, nearLeft),
    arc(SLOT.near, from, nearLeft, nearRight),
  ];
}

/** What holds the five together; `ids` in emission order. */
export function slotTies(ids: readonly string[]): SketchConstraint[] {
  const [center, right, far, left, near] = ids;
  if (
    center === undefined ||
    right === undefined ||
    far === undefined ||
    left === undefined ||
    near === undefined
  ) {
    return [];
  }
  const loop = [right, far, left, near];
  return [
    ...loop.map((id, i): SketchConstraint => ({
      kind: "tangent",
      a: id,
      b: loop[(i + 1) % 4] as string,
      a_point: "end",
      b_point: "start",
    })),
    { kind: "equal", a: far, b: near },
    {
      kind: "coincident",
      a: { entity: center, point: "start" },
      b: { entity: near, point: "center" },
    },
    {
      kind: "coincident",
      a: { entity: center, point: "end" },
      b: { entity: far, point: "center" },
    },
  ];
}
