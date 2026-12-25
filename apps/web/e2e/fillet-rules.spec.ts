/**
 * FILLET-RULES (benchmark 2026-12, top-15 item 6; enclosure notes 10-12): the
 * rib roots of an enclosure rounded as ONE rule fillet, "Ribs x floor", the
 * way Fusion 360's rule fillet does it, and the rule resolved again when a
 * rib is added later.
 *
 * The part: a 120 x 80 x 35 box shelled to 2 mm with the top open, and four
 * 1.2 mm ribs at x = 30, 50, 70, 90, 12 mm tall, standing on the floor
 * (z = 2) and running wall to wall. That is the geometry golden
 * `fillet-rule-ribs-x-floor-enclosure-120x80x35-r0.5` without its bosses, so
 * the volumes below are the same hand derivation with the boss term dropped:
 *
 *   shell   120*80*35 - 116*76*33           = 45072
 *   ribs    4 * 1.2 * 76 * 12               = 4377.6
 *   roots   8 * 76 * r^2 (1 - pi/4), r 0.5  = 152 (1 - pi/4)
 *
 * and a fifth rib adds 1.2 * 76 * 12 = 1094.4 plus two more roots.
 */
import { expect, test, type Page } from "./fixtures";

import { installSceneProbe, waitForCameraStill } from "./invariants";
import { createFeature, rectangleSketch } from "./partSeed";
import { createPartViaApi, SCREENSHOT_DIR, seedSession } from "./support";

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

const SHOTS = `${SCREENSHOT_DIR}/fillet-rules`;
const ROOT = 0.25 * (1 - Math.PI / 4) * 76;
const SHELL = 120 * 80 * 35 - 116 * 76 * 33;
const RIB = 1.2 * 76 * 12;

interface Fixture {
  partId: string;
  token: string;
  ribSketchId: string;
}

/** Closed rectangles, unconstrained: the rib sketch, one per x centre. */
function ribSketch(datumId: string, centres: readonly number[]) {
  const entities = centres.flatMap((x, i) => {
    const [x0, x1, y0, y1] = [x - 0.6, x + 0.6, 1, 79];
    const corners = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ] as const;
    return corners.map((start, k) => {
      const end = corners[(k + 1) % 4] ?? start;
      return {
        id: `r${i}_${k}`,
        kind: "line",
        start: { x: start[0], y: start[1] },
        end: { x: end[0], y: end[1] },
      };
    });
  });
  return {
    type: "sketch",
    version: 1,
    params: {
      plane: { kind: "feature", feature_id: datumId },
      entities,
      constraints: [],
    },
  };
}

async function seedRibbedEnclosure(page: Page): Promise<Fixture> {
  await installSceneProbe(page);
  const account = await seedSession(page);
  const token = account.token;
  const part = await createPartViaApi(page, token, "Ribbed enclosure");
  const outline = await createFeature(page, token, part.id, {
    name: "Sketch1",
    feature: {
      type: "sketch",
      version: 1,
      params: rectangleSketch(0, 0, 120, 80),
    },
    expected_tree_version: 0,
  });
  const box = await createFeature(page, token, part.id, {
    name: "Extrude1",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: outline.feature.id },
        distance_mm: 35,
        operation: "add",
        direction: "normal",
      },
    },
    expected_tree_version: outline.tree_version,
  });
  const shell = await createFeature(page, token, part.id, {
    name: "Shell1",
    feature: {
      type: "shell",
      version: 1,
      params: {
        thickness_mm: 2,
        faces: {
          kind: "faces",
          refs: [
            {
              kind: "subshape",
              feature_id: box.feature.id,
              subshape_type: "face",
              selector: {
                selector_version: 1,
                signature: {
                  subshape_type: "face",
                  surface: "plane",
                  area_mm2: 9600,
                  centroid: { x: 60, y: 40, z: 35 },
                  normal: { x: 0, y: 0, z: 1 },
                },
              },
            },
          ],
        },
      },
    },
    expected_tree_version: box.tree_version,
  });
  const datum = await createFeature(page, token, part.id, {
    name: "Floor plane",
    feature: {
      type: "datum",
      version: 1,
      params: { base: "XY", offset_mm: 2, flip: false },
    },
    expected_tree_version: shell.tree_version,
  });
  const ribs = await createFeature(page, token, part.id, {
    name: "Rib sketch",
    feature: ribSketch(datum.feature.id, [30, 50, 70, 90]),
    expected_tree_version: datum.tree_version,
  });
  await createFeature(page, token, part.id, {
    name: "Ribs",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: ribs.feature.id },
        distance_mm: 12,
        operation: "add",
        direction: "normal",
      },
    },
    expected_tree_version: ribs.tree_version,
  });
  return { partId: part.id, token, ribSketchId: ribs.feature.id };
}

async function apiVolume(page: Page, fx: Fixture): Promise<number> {
  const response = await page.request.post(
    `/api/v1/parts/${fx.partId}/evaluate`,
    { data: {}, headers: { Authorization: `Bearer ${fx.token}` } },
  );
  expect(response.ok(), await response.text()).toBe(true);
  const body = (await response.json()) as {
    properties: { volume: number } | null;
  };
  return body.properties?.volume ?? Number.NaN;
}

async function treeVersion(page: Page, fx: Fixture): Promise<number> {
  const response = await page.request.get(
    `/api/v1/parts/${fx.partId}/features`,
    { headers: { Authorization: `Bearer ${fx.token}` } },
  );
  expect(response.ok(), await response.text()).toBe(true);
  return ((await response.json()) as { tree_version: number }).tree_version;
}

async function waitSolved(page: Page): Promise<void> {
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 90_000,
  });
}

test("the rib roots are one rule fillet, ribs x floor, and a new rib is rounded too", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const fx = await seedRibbedEnclosure(page);
  await page.goto(`/parts/${fx.partId}`);
  await waitSolved(page);
  expect(await apiVolume(page, fx)).toBeCloseTo(SHELL + 4 * RIB, 3);

  // Fillet opens on edge picking, Tangent chain on (FILLET-RULES).
  await page.getByTestId("new-fillet").click();
  await expect(page.getByTestId("fillet-editor")).toBeVisible();
  await expect(page.getByTestId("fillet-mode-pick")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("fillet-tangent-chain")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.getByTestId("fillet-radius").fill("0.5");

  // By rule: Between the Ribs feature and ...
  await page.getByTestId("fillet-mode-rule").click();
  await expect(page.getByTestId("fillet-edges")).toHaveValue("between");
  await page.getByTestId("fillet-rule-a-feature-Ribs").click();
  await expect(page.getByTestId("fillet-submit")).toBeDisabled();

  // ... the whole shell, convex corners only: nothing, and it says so.
  await page.getByTestId("fillet-rule-b-feature-Shell1").click();
  await page.getByTestId("fillet-rule-convexity-convex").click();
  await expect(page.getByTestId("fillet-preview-warning")).toContainText(
    "This rule found no edge to round",
  );
  // Concave: the floor roots AND where each rib meets the walls.
  await page.getByTestId("fillet-rule-convexity-concave").click();
  await expect(page.getByTestId("fillet-preview-count")).toHaveText(
    "Will round 32 edges",
    { timeout: 30_000 },
  );

  // The floor alone: drop the shell, pick one piece of the floor on the
  // model. It stands for its whole plane, so every rib's two roots come.
  await page.getByTestId("fillet-rule-b-feature-Shell1").click();
  await page.getByTestId("fillet-rule-b-pick-faces").click();
  const floor = page.locator(
    '[data-testid^="rule-face-"][aria-label*="centered at 15.7, 40, 2 millimeters"]',
  );
  await expect(floor).toHaveCount(1, { timeout: 30_000 });
  // The default view looks over the near wall, so this piece of floor is
  // buried; its pick mark is reached from the keyboard (Space toggles a
  // pick, Enter is the command's Create).
  await floor.focus();
  await page.keyboard.press("Space");
  await expect(page.getByTestId("fillet-rule-b-faces")).toContainText("Face 1");
  await expect(page.getByTestId("fillet-preview-count")).toHaveText(
    "Will round 8 edges",
    { timeout: 30_000 },
  );
  await page.getByTestId("fillet-preview-count").scrollIntoViewIfNeeded();
  await waitForCameraStill(page);
  await page.screenshot({ path: `${SHOTS}/ribs-x-floor-preview-1280.png` });

  await page.getByTestId("fillet-submit").click();
  await expect(page.getByTestId("fillet-editor")).toHaveCount(0);
  await waitSolved(page);
  expect(await apiVolume(page, fx)).toBeCloseTo(SHELL + 4 * RIB + 8 * ROOT, 3);

  // A fifth rib, added to the rib sketch after the fillet: the rule takes
  // its roots on the rebuild with nothing re-picked.
  const edit = await page.request.patch(
    `/api/v1/parts/${fx.partId}/features/${fx.ribSketchId}`,
    {
      data: {
        expected_tree_version: await treeVersion(page, fx),
        feature: ribSketch(
          // The plane is unchanged; re-read it from the stored sketch.
          await datumOf(page, fx),
          [30, 50, 60, 70, 90],
        ),
      },
      headers: { Authorization: `Bearer ${fx.token}` },
    },
  );
  expect(edit.ok(), await edit.text()).toBe(true);
  expect(await apiVolume(page, fx)).toBeCloseTo(SHELL + 5 * RIB + 10 * ROOT, 3);
  await page.reload();
  await waitSolved(page);
  await waitForCameraStill(page);
  await page.screenshot({ path: `${SHOTS}/ribs-x-floor-five-ribs-1280.png` });
});

async function datumOf(page: Page, fx: Fixture): Promise<string> {
  const response = await page.request.get(
    `/api/v1/parts/${fx.partId}/features`,
    { headers: { Authorization: `Bearer ${fx.token}` } },
  );
  const tree = (await response.json()) as {
    features: {
      id: string;
      feature: { params: { plane?: { feature_id?: string } } };
    }[];
  };
  const sketch = tree.features.find((f) => f.id === fx.ribSketchId);
  const id = sketch?.feature.params.plane?.feature_id;
  if (id === undefined) throw new Error("the rib sketch lost its plane");
  return id;
}
