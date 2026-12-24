/**
 * Which drawn curve a pointer means (DRAW-CONCENTRIC-PICK).
 *
 * The sheet's edges overlap wherever a part is worth drawing: a bore inside a
 * boss, a counterbore, an outline a neighbour's hit band runs under. Paint order
 * says nothing about which one the user is pointing at, so the pick is decided
 * by distance: the nearest curve within the pick reach wins, whichever was drawn
 * last. At the same spot a visible edge beats a hidden one, because the visible
 * one is what the user can see they are pointing at.
 */
import { drawing } from "@loft/design";

import type { Point2D, SvgEdge } from "./layout";

/** How far (sheet mm) from a curve a pointer still picks it: half the hit band. */
export const PICK_REACH_MM = drawing.pickHitMm / 2;

/** Two curves nearer each other than this (sheet mm, about a pixel) are one
 * spot to a pointer: a hidden edge must be nearer by more than this to win. */
export const SAME_SPOT_MM = 0.35;

function segmentDistance(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t =
    len2 === 0
      ? 0
      : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** The distance (sheet mm) from `p` to the drawn curve. */
export function edgeDistance(edge: SvgEdge, p: Point2D): number {
  if (edge.kind === "line") {
    return segmentDistance(
      p,
      { x: edge.x1, y: edge.y1 },
      { x: edge.x2, y: edge.y2 },
    );
  }
  if (edge.kind === "circle") {
    return Math.abs(Math.hypot(p.x - edge.cx, p.y - edge.cy) - edge.r);
  }
  let nearest = Number.POSITIVE_INFINITY;
  for (let i = 1; i < edge.points.length; i += 1) {
    nearest = Math.min(
      nearest,
      segmentDistance(p, edge.points[i - 1]!, edge.points[i]!),
    );
  }
  return nearest;
}

/**
 * The index of the edge a pointer at `p` picks, or null when no pickable edge is
 * within reach. Only dimensionable edges compete: the others offer nothing to
 * pick, so they must not shadow one that does.
 */
export function nearestEdge(
  edges: readonly SvgEdge[],
  p: Point2D,
  reachMm: number = PICK_REACH_MM,
): number | null {
  let best: number | null = null;
  let bestAt = Number.POSITIVE_INFINITY;
  let bestVisible: number | null = null;
  let bestVisibleAt = Number.POSITIVE_INFINITY;
  edges.forEach((edge, i) => {
    if (!edge.dimensionable || edge.sourceEdge === null) return;
    const d = edgeDistance(edge, p);
    if (d > reachMm) return;
    if (d < bestAt) {
      best = i;
      bestAt = d;
    }
    if (edge.visible && d < bestVisibleAt) {
      bestVisible = i;
      bestVisibleAt = d;
    }
  });
  return bestVisible !== null && bestVisibleAt <= bestAt + SAME_SPOT_MM
    ? bestVisible
    : best;
}

/** Map a client (screen px) point into the SVG's own user space (sheet mm),
 * inverting the on-screen fit transform. Uses `createSVGPoint`/`getScreenCTM`
 * (present in every browser that runs the viewport); returns the raw client
 * point in the rare env where the CTM is unavailable so a drag is a no-op, never
 * a throw. */
export function clientPointToSvg(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
): { x: number; y: number } {
  const ctm = svg.getScreenCTM ? svg.getScreenCTM() : null;
  if (!ctm || typeof svg.createSVGPoint !== "function") {
    return { x: clientX, y: clientY };
  }
  const pt = svg.createSVGPoint();
  pt.x = clientX;
  pt.y = clientY;
  const mapped = pt.matrixTransform(ctm.inverse());
  return { x: mapped.x, y: mapped.y };
}
