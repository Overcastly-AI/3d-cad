import { Vector3, type Camera } from "three";

import { entityPolylines } from "../sketch/geometry";
import { planeToWorld, type PlaneBasis } from "../sketch/plane";
import type { SketchEntity } from "../sketch/tools";
import { polylineTaken, type BoxDrag, type BoxMode } from "./boxSelect";

/**
 * The ids of the sketch entities a box takes, projected through the live
 * camera: a window wants the whole entity inside, a crossing any part of it.
 */
export function entitiesInBox(
  entities: readonly SketchEntity[],
  basis: PlaneBasis,
  camera: Camera,
  canvas: DOMRect,
  drag: BoxDrag,
  mode: BoxMode,
): string[] {
  const scratch = new Vector3();
  return entities
    .filter((entity) => {
      const lines = entityPolylines(entity);
      const taken = (line: (typeof lines)[number]) => {
        const flat: number[] = [];
        for (const p of line) {
          const w = planeToWorld(basis, p);
          scratch.set(w[0], w[1], w[2]).project(camera);
          flat.push(
            canvas.left + ((scratch.x + 1) / 2) * canvas.width,
            canvas.top + ((1 - scratch.y) / 2) * canvas.height,
          );
        }
        return polylineTaken(flat, drag, mode);
      };
      return lines.length > 0 && mode === "window"
        ? lines.every(taken)
        : lines.some(taken);
    })
    .map((entity) => entity.id);
}
