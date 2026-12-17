/**
 * A line's length and a round's radius, as drawn: the prefill a new length or
 * radius dimension opens with. Moved out of `constraints.ts` unchanged
 * (FILE-SIZE-RATCHET, SKETCH-OFFSET-CHAIN).
 */
import type { SketchEntity } from "./tools";

export const measuredLength = (entity: SketchEntity): number =>
  entity.kind === "line"
    ? Math.hypot(entity.end.x - entity.start.x, entity.end.y - entity.start.y)
    : 0;

export const measuredRadius = (entity: SketchEntity): number => {
  if (entity.kind === "circle") return entity.radius;
  if (entity.kind === "arc") {
    return Math.hypot(
      entity.start.x - entity.center.x,
      entity.start.y - entity.center.y,
    );
  }
  return 0;
};
