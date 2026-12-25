/**
 * EDGE-LOOP-SELECT — Fusion 360's fillet takes a FACE (all its edges) and a
 * double-click on an edge takes its LOOP. Before this, the only way to round a
 * plate's top rim was four separate clicks, and a hole's rim needed a click per
 * edge segment.
 *
 * The fixture is the case that tells face from loop: a 40 x 40 x 10 plate with
 * a Ø10 hole through it. The top face is bounded by TWO loops, the outer rim
 * and the hole's rim, so:
 *
 *  - a click on the top face takes both loops, and a second click drops them;
 *  - a double-click on the top face takes its outer loop only;
 *  - a double-click on the hole's rim takes only the hole's loop;
 *  - a double-click on the front rim edge adds the outer loop.
 *
 * Every pick is driven with the real pointer at a projected point of the
 * geometry (no pick-mark clicks), and the saved fillet is read back from the
 * API to prove the picks went through the stable signature path: one
 * `{kind: "subshape", subshape_type: "edge"}` ref per edge, no indices.
 */
import { expect, test, type Page } from "./fixtures";

import { installSceneProbe, waitForCameraStill } from "./invariants";
import { boltCircleSketch, createFeature, rectangleSketch } from "./partSeed";
import {
  createPartViaApi,
  SCREENSHOT_DIR,
  seedSession,
  waitForFrames,
} from "./support";
import { screenOfOcct } from "./worldScreen";

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

const W = 40;
const T = 10;
const HOLE_R = 5;

interface Seeded {
  token: string;
  partId: string;
}

async function seedHolePlate(page: Page): Promise<Seeded> {
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, "Holed plate");
  const plate = await createFeature(page, account.token, part.id, {
    name: "Sketch1",
    feature: {
      type: "sketch",
      version: 1,
      params: rectangleSketch(0, 0, W, W),
    },
    expected_tree_version: 0,
  });
  const solid = await createFeature(page, account.token, part.id, {
    name: "Extrude1",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: plate.feature.id },
        distance_mm: T,
        operation: "add",
        direction: "normal",
      },
    },
    expected_tree_version: plate.tree_version,
  });
  const hole = await createFeature(page, account.token, part.id, {
    name: "Sketch2",
    feature: {
      type: "sketch",
      version: 1,
      params: boltCircleSketch(1, { x: W / 2, y: W / 2 }, 0, HOLE_R),
    },
    expected_tree_version: solid.tree_version,
  });
  await createFeature(page, account.token, part.id, {
    name: "Extrude2",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: hole.feature.id },
        distance_mm: T,
        operation: "cut",
        direction: "normal",
      },
    },
    expected_tree_version: hole.tree_version,
  });
  return { token: account.token, partId: part.id };
}

/** The hole's rim edges on the top face, counted from the pick marks' names. */
async function topCircleEdges(page: Page): Promise<number> {
  const labels = await page
    .locator('[data-testid^="edge-pick-"]')
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("aria-label")));
  return labels.filter(
    (label) =>
      label !== null && /circle, centered at .*, 10 millimeters/.test(label),
  ).length;
}

function picked(n: number): string {
  return n === 0
    ? "No edges picked"
    : n === 1
      ? "1 edge picked"
      : `${n} edges picked`;
}

test("a face takes its edges and a double-click takes a loop", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await installSceneProbe(page);
  const fx = await seedHolePlate(page);
  await page.goto(`/parts/${fx.partId}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 90_000,
  });

  await page.getByTestId("new-fillet").click();
  await expect(page.getByTestId("fillet-editor")).toBeVisible();
  await page.getByTestId("fillet-radius").fill("1");
  await page.getByTestId("fillet-mode-pick").click();
  const marks = page.locator('[data-testid^="edge-pick-"]');
  await expect(marks.first()).toBeVisible({ timeout: 30_000 });
  await waitForCameraStill(page);
  await waitForFrames(page, 4);

  const hole = await topCircleEdges(page);
  expect(hole, "the hole's rim is on offer").toBeGreaterThanOrEqual(1);
  const count = page.getByTestId("selected-count");
  const viewport = page.getByTestId("viewport");

  // HOVER a point of the top face clear of every edge: the face is addressed
  // (and a click there would take its edges), no edge is.
  const onTop = await screenOfOcct(page, [8, 8, T]);
  await page.mouse.move(onTop.x, onTop.y);
  await expect(viewport).toHaveAttribute("data-edge-pick-face-hover", /\d+/);
  await expect(viewport).not.toHaveAttribute("data-edge-pick-hover", /.*/);
  await page.screenshot({ path: `${SCREENSHOT_DIR}/selection-face-hover.png` });

  // CLICK the face: the outer rim (4) and the hole's rim, together.
  await page.mouse.click(onTop.x, onTop.y);
  await expect(count).toHaveText(picked(4 + hole));
  await page.screenshot({ path: `${SCREENSHOT_DIR}/selection-face-pick.png` });

  // A second click on the same face takes them all back out.
  await page.mouse.click(onTop.x, onTop.y);
  await expect(count).toHaveText(picked(0));

  // DOUBLE-CLICK the face: its outer loop only, not the hole's rim.
  await page.mouse.dblclick(onTop.x, onTop.y);
  await expect(count).toHaveText(picked(4));
  await page.getByTestId("fillet-pick-clear").click();
  await expect(count).toHaveText(picked(0));

  // DOUBLE-CLICK the hole's rim, on its near side: only the hole's loop.
  const rim = await screenOfOcct(page, [W / 2, W / 2 - HOLE_R, T]);
  await page.mouse.move(rim.x, rim.y);
  await expect(viewport).toHaveAttribute("data-edge-pick-hover", /\d+/);
  await page.mouse.dblclick(rim.x, rim.y);
  await expect(count).toHaveText(picked(hole));

  // DOUBLE-CLICK the outer front rim edge, on the edge itself rather than its
  // mid-span mark: its loop joins the hole's.
  const front = await screenOfOcct(page, [W / 4, 0, T]);
  await page.mouse.dblclick(front.x, front.y);
  await expect(count).toHaveText(picked(4 + hole));
  await page.screenshot({ path: `${SCREENSHOT_DIR}/selection-loop-pick.png` });

  // Create: the fillet builds, and the picks are stored as signature refs.
  await page.getByTestId("fillet-submit").click();
  await expect(page.getByTestId("fillet-editor")).toBeHidden({
    timeout: 30_000,
  });
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 90_000,
  });
  const response = await page.request.get(
    `/api/v1/parts/${fx.partId}/features`,
    { headers: { Authorization: `Bearer ${fx.token}` } },
  );
  expect(response.ok()).toBe(true);
  const tree = (await response.json()) as {
    features: {
      feature: {
        type: string;
        params: {
          edges?: {
            kind: string;
            refs?: { kind: string; subshape_type: string }[];
          };
        };
      };
    }[];
  };
  const fillet = tree.features.find((f) => f.feature.type === "fillet");
  expect(fillet?.feature.params.edges?.kind).toBe("edges");
  const refs = fillet?.feature.params.edges?.refs ?? [];
  expect(refs).toHaveLength(4 + hole);
  for (const ref of refs) {
    expect(ref).toMatchObject({ kind: "subshape", subshape_type: "edge" });
  }
});
