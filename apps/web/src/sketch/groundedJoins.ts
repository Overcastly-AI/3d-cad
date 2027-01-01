/**
 * The joins a finished shape's snaps earned (SNAP-3), with the part of the
 * sketch's frame they name grounded: pure, no store.
 *
 * Snapping to the plane's zero references a datum that may not be in the buffer
 * yet; `groundDatums` is the same call `applyConstraint` makes, so the origin is
 * materialised and PINNED by exactly one code path. Without the pin a coincident
 * to the origin is satisfiable by moving the origin, which would take the
 * sketch's zero with it.
 */
import { constraintEntityRefs, type SketchConstraint } from "./constraints";
import { datumFrame, groundDatums } from "./datum";
import { inferredCoincidents, type SnapAnchor } from "./snap";
import type { SketchEntity } from "./tools";

export function withGroundedJoins(
  anchors: readonly SnapAnchor[],
  emitted: readonly SketchEntity[],
  entities: readonly SketchEntity[],
  constraints: readonly SketchConstraint[],
  frameHalfMm: number,
): { entities: SketchEntity[]; added: SketchConstraint[] } {
  const placed = [...entities, ...emitted];
  const inferred = inferredCoincidents(anchors, emitted, constraints);
  if (inferred.length === 0) return { entities: placed, added: [] };
  const grounded = groundDatums(
    placed,
    inferred.flatMap(constraintEntityRefs),
    datumFrame(frameHalfMm),
  );
  return {
    entities: grounded.entities,
    added: [...inferred, ...grounded.constraints],
  };
}
