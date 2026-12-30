/** How a section's cut face is hatched, for the viewport and for a picture. The
 * colors and the pitch are tokens; this is the tile they are drawn on. */
import { section } from "@loft/design/tokens";
import type { Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import { Matrix4, Vector4 } from "three";

/** The tile, in its own pixels and on the model. */
export const HATCH_TILE_PX = 64;
export const HATCH_TILE_MM = 20;
export const HATCH_LINE_PX = 2;

/** The mesh the cut face is drawn with. */
export const CAP_NAME = "section-cap";

/** The share of the way from one line to the next that is ink, to one side. */
export const HATCH_INK =
  ((HATCH_LINE_PX / 2) * Math.SQRT2) / section.hatchPitchPx;

/** For a point p of the world, xyz . p + w counts the hatch lines passed: a
 * whole number is the middle of one. Read off the drawn *cap*, so that a
 * picture's lines are the viewport's. */
export function hatchLines(cap: Mesh): Vector4 {
  const { width } = (cap.geometry as PlaneGeometry).parameters;
  const repeat = (cap.material as MeshBasicMaterial).map?.repeat.x;
  const tiles = repeat ?? width / HATCH_TILE_MM;
  const step = (tiles * HATCH_TILE_PX) / section.hatchPitchPx / width;
  const { elements: e } = new Matrix4().copy(cap.matrixWorld).invert();
  // The lines run where the quad's own x and y are equally far along.
  const at = (i: number) => (e[i * 4]! - e[i * 4 + 1]!) * step;
  return new Vector4(at(0), at(1), at(2), at(3));
}
