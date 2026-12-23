/**
 * THE BENCHMARK ENCLOSURE'S RIB FLOOR (docs/reference-parts/benchmark-2026-12.md,
 * part 3), built through the API so a picking spec pays browser time only for
 * the picking: a 120 x 80 x 35 box shelled to 2 mm with the top open, a 1 mm
 * lip 1.5 mm tall on the inner half of the rim, and four 1.2 x 12 ribs across
 * the floor at x = 30 / 50 / 70 / 90.
 *
 * Draft, the R6 / R3 body fillets and the bosses are left out: they add edges
 * but not the condition the benchmark fought, which is eight rib-root edges
 * each sitting under a rib top edge in plan, and half of them behind a rib
 * from any one side.
 */
import type { Page } from "./fixtures";

import { createFeature, rectangleSketch } from "./partSeed";

export const BOX = { w: 120, d: 80, h: 35 } as const;
export const WALL = 2;
export const LIP = 1.5;
export const RIB = { width: 1.2, height: 12, xs: [30, 50, 70, 90] } as const;

/** Several rectangles in ONE XY sketch: ids made unique per loop. */
function rectanglesSketch(
  rects: readonly { x0: number; y0: number; w: number; h: number }[],
) {
  const entities: unknown[] = [];
  const constraints: unknown[] = [];
  rects.forEach((r, i) => {
    const one = rectangleSketch(r.x0, r.y0, r.w, r.h);
    const id = (e: string) => `r${i}${e}`;
    for (const e of one.entities) entities.push({ ...e, id: id(e.id) });
    for (const c of one.constraints) {
      const renamed = JSON.parse(
        JSON.stringify(c).replace(/"(e\d)"/g, (_m, e: string) => `"${id(e)}"`),
      ) as { kind: string };
      // One grounded point per loop is plenty; distances/H/V stay.
      constraints.push(renamed);
    }
  });
  return { plane: { kind: "datum_plane", plane: "XY" }, entities, constraints };
}

/** A rib root edge: where rib `x`'s side face meets the floor (z = WALL). */
export function ribRootEdges(): { x: number; y: number; z: number }[] {
  return RIB.xs.flatMap((x) => [
    { x: x - RIB.width / 2, y: BOX.d / 2, z: WALL },
    { x: x + RIB.width / 2, y: BOX.d / 2, z: WALL },
  ]);
}

export async function seedRibEnclosure(
  page: Page,
  token: string,
  partId: string,
): Promise<void> {
  const sketch = await createFeature(page, token, partId, {
    name: "Sketch1",
    feature: {
      type: "sketch",
      version: 1,
      params: rectangleSketch(0, 0, BOX.w, BOX.d),
    },
    expected_tree_version: 0,
  });
  const solid = await createFeature(page, token, partId, {
    name: "Extrude1",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketch.feature.id },
        distance_mm: BOX.h,
        operation: "add",
        direction: "normal",
      },
    },
    expected_tree_version: sketch.tree_version,
  });
  const shell = await createFeature(page, token, partId, {
    name: "Shell1",
    feature: {
      type: "shell",
      version: 1,
      params: {
        thickness_mm: WALL,
        faces: {
          kind: "faces",
          refs: [
            {
              kind: "subshape",
              feature_id: solid.feature.id,
              subshape_type: "face",
              selector: {
                selector_version: 1,
                signature: {
                  subshape_type: "face",
                  surface: "plane",
                  area_mm2: BOX.w * BOX.d,
                  centroid: { x: BOX.w / 2, y: BOX.d / 2, z: BOX.h },
                  normal: { x: 0, y: 0, z: 1 },
                },
              },
            },
          ],
        },
      },
    },
    expected_tree_version: solid.tree_version,
  });
  // The lip: a 1 mm ring on the wall's inner half, grown from the floor so it
  // needs no datum (the wall already fills it below the rim).
  const lipSketch = await createFeature(page, token, partId, {
    name: "Sketch2",
    feature: {
      type: "sketch",
      version: 1,
      params: rectanglesSketch([
        { x0: 1, y0: 1, w: BOX.w - 2, h: BOX.d - 2 },
        { x0: 2, y0: 2, w: BOX.w - 4, h: BOX.d - 4 },
      ]),
    },
    expected_tree_version: shell.tree_version,
  });
  const lip = await createFeature(page, token, partId, {
    name: "Extrude2",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: lipSketch.feature.id },
        distance_mm: BOX.h + LIP,
        operation: "add",
        direction: "normal",
      },
    },
    expected_tree_version: lipSketch.tree_version,
  });
  const ribSketch = await createFeature(page, token, partId, {
    name: "Sketch3",
    feature: {
      type: "sketch",
      version: 1,
      params: rectanglesSketch(
        RIB.xs.map((x) => ({
          x0: x - RIB.width / 2,
          y0: WALL,
          w: RIB.width,
          h: BOX.d - 2 * WALL,
        })),
      ),
    },
    expected_tree_version: lip.tree_version,
  });
  await createFeature(page, token, partId, {
    name: "Extrude3",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: ribSketch.feature.id },
        distance_mm: WALL + RIB.height,
        operation: "add",
        direction: "normal",
      },
    },
    expected_tree_version: ribSketch.tree_version,
  });
}
