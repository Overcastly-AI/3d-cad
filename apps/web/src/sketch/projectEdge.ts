/**
 * A picked body edge to the sketch entity it lands as (SKETCH-PROJECT-EDGES).
 *
 * The server re-projects every projected entity on each solve, so this is the
 * honest first draw, not the authority. It reads the edge's exact signature
 * points (never the tessellated polyline), so the first draw and the kernel's
 * agree to round-off.
 */
import type { OverlayEdge, Vec3 } from "../api/measure";
import { edgeCircle } from "../measure/geometry";
import {
  occtToSceneTuple,
  type PlaneBasis,
  type Point2D,
  worldToPlane,
} from "./plane";
import type { SketchProjection } from "./project";
import type { SketchEntity } from "./tools";

/** Why an edge cannot be projected, said to the user. */
export type ProjectRefusal =
  | { reason: "folded"; hint: string }
  | { reason: "in_context"; hint: string }
  | { reason: "degenerate"; hint: string };

export const PROJECT_IN_CONTEXT_CURVE_HINT =
  "Only straight and circular edges of another component can be projected yet.";
const PROJECT_FOLDED_HINT =
  "That curve is seen edge-on and folds back on itself, so it has no outline here.";
const PROJECT_DEGENERATE_HINT =
  "That edge runs straight at the sketch, so it projects to a point.";

/** Below this (mm) two projected points are the same point. */
const DEGENERATE_MM = 1e-6;

/** Off-parallel tolerance for a circle's axis vs the sketch normal (|sin|). */
const PARALLEL_TOL = 1e-6;

const toPlane = (basis: PlaneBasis, p: Vec3): Point2D =>
  worldToPlane(basis, occtToSceneTuple([p.x, p.y, p.z]));

const same = (a: Point2D, b: Point2D): boolean =>
  Math.hypot(a.x - b.x, a.y - b.y) < DEGENERATE_MM;

/**
 * The entity a picked overlay edge projects to on `basis` (the sketch plane,
 * SCENE frame — what `resolveSpecBasis` returns), or why it cannot be.
 *
 *  - A line: its two exact signature endpoints, projected. Start is `end_a`
 *    (the kernel keeps the ends in their slots on re-projection).
 *  - A circle seen face-on: a circle when closed, else a CCW arc through the
 *    exact start/mid/end.
 *  - Any other curve (a drafted corner's ellipse, a tilted circle, a B-spline):
 *    a FITTED SPLINE, drawn first through the overlay's polyline; the server's
 *    first solve replaces it with one within 1e-7 mm of the true curve
 *    (SKETCH-PROJECT-SPLINE). Seen edge-on and running one way, it is a line.
 *
 * `anchorFeatureId` is the body-affecting feature the edge belongs to (the
 * body before the sketch), stamped as the ref's `feature_id`.
 */
export function projectOverlayEdge(
  edge: OverlayEdge,
  basis: PlaneBasis,
  anchorFeatureId: string,
  id: string,
): { entity: SketchEntity } | ProjectRefusal {
  const signature = edge.signature;
  const projection: SketchProjection = {
    edge: {
      kind: "subshape",
      feature_id: anchorFeatureId,
      subshape_type: "edge",
      selector: { selector_version: 1, signature },
    },
  };
  if (signature.curve === "line") {
    const start = toPlane(basis, signature.end_a);
    const end = toPlane(basis, signature.end_b);
    if (same(start, end)) {
      return { reason: "degenerate", hint: PROJECT_DEGENERATE_HINT };
    }
    return {
      entity: {
        id,
        kind: "line",
        start,
        end,
        construction: false,
        projection,
      },
    };
  }
  const circle = signature.curve === "circle" ? edgeCircle(edge) : null;
  if (circle === null) return projectCurve(edge, basis, projection, id);
  // The circle's own axis, from three exact points on it. A full circle's
  // seam and midpoint are diametric, so take a polyline sample for the third.
  const a = signature.end_a;
  const m = signature.midpoint;
  const third = circle.closed
    ? (edge.polyline[Math.floor(edge.polyline.length / 4)] ?? m)
    : signature.end_b;
  const axis = cross(sub(m, a), sub(third, a));
  const sceneNormal = basis.normal;
  const axisScene = occtToSceneTuple([axis.x, axis.y, axis.z]);
  const axisLength = Math.hypot(...axisScene);
  if (axisLength > 0) {
    const s = crossTuple(axisScene, sceneNormal);
    if (Math.hypot(...s) / axisLength > PARALLEL_TOL) {
      return projectCurve(edge, basis, projection, id);
    }
  }
  const center = toPlane(basis, circle.centre);
  if (circle.closed) {
    return {
      entity: {
        id,
        kind: "circle",
        center,
        radius: circle.radius,
        construction: false,
        projection,
      },
    };
  }
  // The edge's own direction (curve parameter 0 -> 1) is `start` -> `end`;
  // the signature's ends are sorted, so orient by the midpoint: a sketch arc
  // runs CCW from start to end, so swap the ends when start -> mid -> end
  // turns clockwise in the plane.
  let start = toPlane(basis, signature.end_a);
  let end = toPlane(basis, signature.end_b);
  const mid = toPlane(basis, m);
  if (same(start, end)) {
    return { reason: "degenerate", hint: PROJECT_DEGENERATE_HINT };
  }
  const turn =
    (mid.x - start.x) * (end.y - mid.y) - (mid.y - start.y) * (end.x - mid.x);
  if (turn < 0) [start, end] = [end, start];
  return {
    entity: {
      id,
      kind: "arc",
      center,
      start,
      end,
      construction: false,
      projection,
    },
  };
}

/** The most points a first draw stores (the wire allows 500). */
const MAX_DRAWN_POINTS = 400;

/** An edge that is no line and no face-on circle, from its polyline. */
function projectCurve(
  edge: OverlayEdge,
  basis: PlaneBasis,
  projection: SketchProjection,
  id: string,
): { entity: SketchEntity } | ProjectRefusal {
  let points: Point2D[] = [];
  const stride = Math.ceil(edge.polyline.length / MAX_DRAWN_POINTS);
  edge.polyline.forEach((p, i) => {
    if (i % stride !== 0 && i !== edge.polyline.length - 1) return;
    const at = toPlane(basis, p);
    const last = points[points.length - 1];
    if (last === undefined || !same(last, at)) points.push(at);
  });
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined || points.length < 2) {
    return { reason: "degenerate", hint: PROJECT_DEGENERATE_HINT };
  }
  const shared = { id, construction: false, projection };
  // The exact mid-point too: a shallow curve's polyline can be its two ends.
  const straight = straightness(
    points,
    toPlane(basis, edge.signature.midpoint),
  );
  if (straight === "folded") {
    return { reason: "folded", hint: PROJECT_FOLDED_HINT };
  }
  if (straight === "line") {
    return {
      entity: {
        ...shared,
        kind: "line",
        start: toPlane(basis, edge.signature.end_a),
        end: toPlane(basis, edge.signature.end_b),
      },
    };
  }
  // Counter-clockwise, as the server orients it; an S from its first end.
  let turn = last.x * first.y - first.x * last.y;
  for (let i = 0; i + 1 < points.length; i += 1) {
    const p = points[i] as Point2D;
    const q = points[i + 1] as Point2D;
    turn += p.x * q.y - q.x * p.y;
  }
  const flat =
    Math.abs(turn) <=
    DEGENERATE_MM * Math.hypot(last.x - first.x, last.y - first.y);
  const backwards = flat
    ? first.x > last.x || (first.x === last.x && first.y > last.y)
    : turn < 0;
  if (backwards) points = points.reverse();
  return {
    entity: {
      ...shared,
      kind: "spline",
      points,
      tangents: [
        chord(points[0] as Point2D, points[1] as Point2D),
        chord(
          points[points.length - 2] as Point2D,
          points[points.length - 1] as Point2D,
        ),
      ],
    },
  };
}

const chord = (a: Point2D, b: Point2D): Point2D => ({
  x: b.x - a.x,
  y: b.y - a.y,
});

/** Whether a curve's points lie on one line, and if so run one way along it. */
function straightness(
  points: readonly Point2D[],
  mid: Point2D,
): "line" | "folded" | "curved" {
  const a = points[0] as Point2D;
  const far = [...points, mid].reduce((best, p) =>
    Math.hypot(p.x - a.x, p.y - a.y) > Math.hypot(best.x - a.x, best.y - a.y)
      ? p
      : best,
  );
  const d = chord(a, far);
  const length = Math.hypot(d.x, d.y);
  const off = (p: Point2D): number =>
    Math.abs((p.x - a.x) * d.y - (p.y - a.y) * d.x) / length;
  if ([...points, mid].some((p) => off(p) > DEGENERATE_MM)) return "curved";
  const along = points.map((p) => (p.x - a.x) * d.x + (p.y - a.y) * d.y);
  return along.every((s, i) => i === 0 || s > (along[i - 1] as number))
    ? "line"
    : "folded";
}

const sub = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.x - b.x,
  y: a.y - b.y,
  z: a.z - b.z,
});
const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const crossTuple = (
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): [number, number, number] => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
