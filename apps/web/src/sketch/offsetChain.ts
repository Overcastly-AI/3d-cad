/**
 * THE ASSOCIATIVE OFFSET (SKETCH-OFFSET-CHAIN), the web half: SolidWorks'
 * Offset Entities and Fusion 360's Offset.
 *
 * The Offset tool takes one click on a curve. The geometry service returns the
 * offset of the whole chain joined to it (`/sketch/offset-chain`) together
 * with an `offset` constraint: the ordered chain, one copy per chain curve,
 * the distance and the side. Committing appends both, and from then on every
 * solve re-places the copies from the chain, so an offset of projected rim
 * edges follows the rim. The copies are fixed geometry, like projected ones.
 *
 * Pure functions, no store and no three.js (the constraint layer imports
 * {@link sameIds}, and the shortcut registry loads it in Node).
 */
import type { components } from "@loft/ts-client/gateway";

import type { SketchConstraint } from "./constraints";
import type { Point2D } from "./plane";
import type { SketchEntity } from "./tools";

export type OffsetConstraint = Extract<SketchConstraint, { kind: "offset" }>;
export type ChainOffsetResult =
  components["schemas"]["SketchChainOffsetResult"];
export type SketchOffsetStatus = components["schemas"]["SketchOffsetStatus"];
export type OffsetSickReason = NonNullable<SketchOffsetStatus["reason"]>;

/** Same ids in the same order. */
export function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/** Is this constraint an associative offset? */
export const isOffset = (c: SketchConstraint): c is OffsetConstraint =>
  c.kind === "offset";

/** Every offset copy in the sketch: fixed, placed by the solve. */
export function offsetCopyIds(
  constraints: readonly SketchConstraint[],
): Set<string> {
  return new Set(constraints.filter(isOffset).flatMap((c) => c.entities));
}

/**
 * The sketch with a previewed offset committed: its copies and constraint.
 * `baseConstruction` turns the chain itself into construction geometry
 * (SolidWorks' "Construction geometry: Base geometry"), so the copy, not the
 * chain, bounds the profile: the lip case, offsetting a projected rim.
 */
export function commitOffset(
  entities: readonly SketchEntity[],
  constraints: readonly SketchConstraint[],
  result: ChainOffsetResult,
  baseConstruction = false,
): { entities: SketchEntity[]; constraints: SketchConstraint[] } {
  const chain = new Set(baseConstruction ? result.constraint.source : []);
  return {
    entities: [
      ...entities.map((e) =>
        chain.has(e.id) && e.kind !== "point"
          ? { ...e, construction: true }
          : e,
      ),
      ...(result.entities as SketchEntity[]),
    ],
    constraints: [...constraints, result.constraint],
  };
}

/** The constraints with offset `index` given a new distance and side. */
export function editOffset(
  constraints: readonly SketchConstraint[],
  index: number,
  valueMm: number,
  flip: boolean,
): SketchConstraint[] {
  return constraints.map((c, i) =>
    i === index && isOffset(c)
      ? {
          ...c,
          value_mm: valueMm,
          // A side flipped is not a value typed: the formula stays.
          expression: valueMm === c.value_mm ? (c.expression ?? null) : null,
          flip,
        }
      : c,
  );
}

/** One sentence for what a commit did. */
export function offsetNote(count: number): string {
  return count === 1
    ? "Offset added. It follows its curve."
    : `Offset added: ${count} curves follow their chain.`;
}

/** The middle of a line or an arc, or a circle's top. */
function middleOf(entity: SketchEntity): Point2D | null {
  switch (entity.kind) {
    case "line":
      return {
        x: (entity.start.x + entity.end.x) / 2,
        y: (entity.start.y + entity.end.y) / 2,
      };
    case "circle":
      return { x: entity.center.x, y: entity.center.y + entity.radius };
    case "arc": {
      const r = Math.hypot(
        entity.start.x - entity.center.x,
        entity.start.y - entity.center.y,
      );
      const a0 = Math.atan2(
        entity.start.y - entity.center.y,
        entity.start.x - entity.center.x,
      );
      let a1 = Math.atan2(
        entity.end.y - entity.center.y,
        entity.end.x - entity.center.x,
      );
      if (a1 <= a0) a1 += 2 * Math.PI;
      const mid = (a0 + a1) / 2;
      return {
        x: entity.center.x + r * Math.cos(mid),
        y: entity.center.y + r * Math.sin(mid),
      };
    }
    case "spline":
      return entity.points[Math.floor(entity.points.length / 2)] ?? null;
    default:
      return null;
  }
}

/**
 * Where an offset's distance label sits: halfway between the first chain
 * curve and its copy, so it reads as the gap it drives.
 */
export function offsetGlyphAnchor(
  constraint: OffsetConstraint,
  entities: readonly SketchEntity[],
): Point2D | null {
  const byId = new Map(entities.map((e) => [e.id, e]));
  const source = byId.get(constraint.source[0] ?? "");
  const copy = byId.get(constraint.entities[0] ?? "");
  const a = source === undefined ? null : middleOf(source);
  const b = copy === undefined ? null : middleOf(copy);
  if (a === null || b === null) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** A sentence for each sick reason: the hazard's tooltip, in plain words. */
export const OFFSET_SICK_TEXT: Readonly<Record<OffsetSickReason, string>> = {
  collapsed:
    "At this distance part of the chain collapses. The offset keeps its last position.",
  no_corner:
    "Two neighboring offset curves no longer meet. The offset keeps its last position.",
  not_a_chain:
    "Its curves are no longer joined end to end. The offset keeps its last position.",
  unsupported:
    "A curve of its chain cannot be offset. The offset keeps its last position.",
  not_converged: "The chain kept moving. The offset keeps its last position.",
};

/** The sick offsets of the last solve, by constraint index. */
export function sickOffsets(
  statuses: readonly SketchOffsetStatus[],
): Map<number, OffsetSickReason> {
  const sick = new Map<number, OffsetSickReason>();
  for (const status of statuses) {
    if (status.state === "sick") {
      sick.set(status.constraint_index, status.reason ?? "collapsed");
    }
  }
  return sick;
}
