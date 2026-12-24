/**
 * Sketch entity → renderable primitives (pure math, no three.js).
 *
 * Every entity flattens to plane-space polylines; the viewport turns them
 * into ONE world-space LineSegments buffer per layer (buffer / preview /
 * solved) — one draw call each, nothing per-entity in the render loop.
 */
import type { components } from "@loft/ts-client/gateway";

import { planeToWorld, type PlaneBasis, type Point2D } from "./plane";
import { namedPoints, type SketchPick } from "./pick";
import { splinePolyline } from "./spline";
import type { SketchEntity } from "./tools";

export type SolvedSketchData = components["schemas"]["SolvedSketchData"];

/** Chord count for a full circle — smooth at sketch scale, still cheap. */
export const CIRCLE_SEGMENTS = 96;

const TWO_PI = Math.PI * 2;

/** The arc member of the entity union (kept named — three modules narrow it). */
export type ArcEntity = Extract<SketchEntity, { kind: "arc" }>;

/**
 * An arc resolved to its polar frame: centre, radius, start angle and CCW
 * sweep (the schema invariant — start → end counter-clockwise). ONE place
 * derives it; the renderer, the anchor and the snap math all read it, so an
 * arc is never re-derived slightly differently in two files.
 */
export interface ArcFrame {
  center: Point2D;
  radius: number;
  startAngle: number;
  /** CCW sweep in radians, always in (0, 2π]. */
  sweep: number;
}

export function arcFrame(entity: ArcEntity): ArcFrame {
  const radius = Math.hypot(
    entity.start.x - entity.center.x,
    entity.start.y - entity.center.y,
  );
  const startAngle = Math.atan2(
    entity.start.y - entity.center.y,
    entity.start.x - entity.center.x,
  );
  const endAngle = Math.atan2(
    entity.end.y - entity.center.y,
    entity.end.x - entity.center.x,
  );
  // Zero comes back as a full sweep only when start === end, which placement
  // rejects.
  let sweep = endAngle - startAngle;
  if (sweep <= 0) sweep += TWO_PI;
  return { center: entity.center, radius, startAngle, sweep };
}

/** The point on the arc at a given fraction (0 = start, 1 = end) of its sweep. */
export function arcPointAt(frame: ArcFrame, fraction: number): Point2D {
  const angle = frame.startAngle + frame.sweep * fraction;
  return {
    x: frame.center.x + frame.radius * Math.cos(angle),
    y: frame.center.y + frame.radius * Math.sin(angle),
  };
}

function circlePolyline(
  center: Point2D,
  radius: number,
  startAngle: number,
  sweep: number,
  segments: number,
): Point2D[] {
  const points: Point2D[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const angle = startAngle + (sweep * i) / segments;
    points.push({
      x: center.x + radius * Math.cos(angle),
      y: center.y + radius * Math.sin(angle),
    });
  }
  return points;
}

/** Flatten one entity to plane-space polylines (arcs/circles are sampled). */
export function entityPolylines(entity: SketchEntity): Point2D[][] {
  switch (entity.kind) {
    case "point":
      return [];
    case "line":
      return [[entity.start, entity.end]];
    case "circle": {
      const polyline = circlePolyline(
        entity.center,
        entity.radius,
        0,
        TWO_PI,
        CIRCLE_SEGMENTS,
      );
      // Close the loop exactly (cos/sin of 2π drift in float).
      polyline[polyline.length - 1] = { ...(polyline[0] as Point2D) };
      return [polyline];
    }
    case "arc": {
      const { center, radius, startAngle, sweep } = arcFrame(entity);
      const segments = Math.max(
        8,
        Math.ceil((CIRCLE_SEGMENTS * sweep) / TWO_PI),
      );
      return [circlePolyline(center, radius, startAngle, sweep, segments)];
    }
    case "spline":
      // A centripetal Catmull-Rom sampled through the fit points — interpolating
      // (passes through each one) and cusp-free. This is a VISUAL approximation
      // of the server-authoritative C2 B-spline (`sampleSpline` docs the split):
      // it renders smooth and honours the fit points; the true profile edge,
      // mesh, and export come from the geometry service.
      return [splinePolyline(entity)];
  }
}

/**
 * A representative point ON the entity (its visual midpoint) in plane space —
 * where a transient inline editor (e.g. the offset distance field) anchors so
 * it reads as attached to the curve it addresses.
 */
export function entityAnchor(entity: SketchEntity): Point2D {
  switch (entity.kind) {
    case "point":
      return entity.position;
    case "line":
      return {
        x: (entity.start.x + entity.end.x) / 2,
        y: (entity.start.y + entity.end.y) / 2,
      };
    case "circle":
      return { x: entity.center.x + entity.radius, y: entity.center.y };
    case "arc":
      return arcPointAt(arcFrame(entity), 0.5);
    case "spline": {
      // The mid-vertex of the sampled curve — a point that lies ON the ink, so
      // an inline editor reads as attached to the spline rather than to a fit
      // point off the curve.
      const sampled = splinePolyline(entity);
      return (
        sampled[Math.floor(sampled.length / 2)] ?? (entity.points[0] as Point2D)
      );
    }
  }
}

/** The entity's defining points (endpoints, centers) in plane space. */
export function definingPoints(entity: SketchEntity): Point2D[] {
  switch (entity.kind) {
    case "point":
      return [entity.position];
    case "line":
      return [entity.start, entity.end];
    case "circle":
      return [entity.center];
    case "arc":
      return [entity.center, entity.start, entity.end];
    case "spline":
      // The fit points ARE the spline's defining points — the same brass dots
      // a constraint now addresses as `fitN` (see `namedPoints`). A fitted
      // spline's are samples of its curve: only its ends show.
      return entity.tangents
        ? namedPoints(entity).map((n) => n.at)
        : entity.points;
  }
}

/**
 * All entities of one layer → a world-space segment-pair position buffer
 * (xyzxyz per segment end), ready for a THREE.LineSegments geometry.
 */
export function entitySegmentPositions(
  entities: readonly SketchEntity[],
  basis: PlaneBasis,
): Float32Array {
  let segmentCount = 0;
  const polylinesPerEntity: Point2D[][][] = [];
  for (const entity of entities) {
    const polylines = entityPolylines(entity);
    polylinesPerEntity.push(polylines);
    for (const polyline of polylines) {
      segmentCount += Math.max(0, polyline.length - 1);
    }
  }
  const positions = new Float32Array(segmentCount * 6);
  let offset = 0;
  for (const polylines of polylinesPerEntity) {
    for (const polyline of polylines) {
      for (let i = 0; i + 1 < polyline.length; i += 1) {
        const a = planeToWorld(basis, polyline[i] as Point2D);
        const b = planeToWorld(basis, polyline[i + 1] as Point2D);
        positions.set(a, offset);
        positions.set(b, offset + 3);
        offset += 6;
      }
    }
  }
  return positions;
}

/** Point picks of the selection/hover → world-space xyz buffer. */
export function pickedPointPositions(
  picks: readonly SketchPick[],
  entities: readonly SketchEntity[],
  basis: PlaneBasis,
): Float32Array {
  const byId = new Map(entities.map((e) => [e.id, e]));
  const points: Point2D[] = [];
  for (const pick of picks) {
    if (pick.kind !== "point") continue;
    const entity = byId.get(pick.entity);
    if (entity === undefined) continue;
    const named = namedPoints(entity).find((n) => n.point === pick.point);
    if (named !== undefined) points.push(named.at);
  }
  const positions = new Float32Array(points.length * 3);
  points.forEach((point, i) => {
    positions.set(planeToWorld(basis, point), i * 3);
  });
  return positions;
}

/** All defining points of one layer → world-space xyz buffer for THREE.Points. */
export function definingPointPositions(
  entities: readonly SketchEntity[],
  basis: PlaneBasis,
): Float32Array {
  const points: Point2D[] = [];
  for (const entity of entities) {
    points.push(...definingPoints(entity));
  }
  const positions = new Float32Array(points.length * 3);
  points.forEach((point, i) => {
    positions.set(planeToWorld(basis, point), i * 3);
  });
  return positions;
}
