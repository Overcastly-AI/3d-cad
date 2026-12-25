import { expect as baseExpect, test, type Page } from "./fixtures";

import { installSceneProbe, waitForCameraStill } from "./invariants";
import { createFeature, rectangleSketch } from "./partSeed";
import {
  createPartViaApi,
  distinctCanvasColors,
  expectSeatsSettled,
  SCREENSHOT_DIR,
  seedSession,
  withStableSessionEmail,
} from "./support";

/**
 * Editing a feature rolls the model back to just before it, as SolidWorks and
 * Fusion 360 do, so a repair is offered the body the feature is built on.
 *
 * An 80 x 60 x 10 plate, a feature whose face or edge is lost, then a boss
 * (40 x 60 x 25 on the plate's left half) that builds without it. On the whole
 * part half of the plate's top face is under the boss and the highest face is
 * the boss's: a pick there names something that does not exist at the
 * feature's own step, and the repair never took.
 *
 * Plate 48000 + boss above it 40 x 60 x 15 = 36000: 84000 mm³.
 */
const WHOLE = 84_000;
const SHOTS = `${SCREENSHOT_DIR}/repair-mid-tree`;
/** Rows: Plate sketch, Plate, the feature, Boss sketch, Boss. */
const SUBJECT = 2;

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
test.setTimeout(300_000);
/** A loaded CI runner can take longer than the default 5 s to redraw. */
const expect = baseExpect.configure({ timeout: 30_000 });

interface Seeded {
  partId: string;
  auth: { Authorization: string };
}

async function seed(
  page: Page,
  name: string,
  subject: (plateId: string) => Record<string, unknown>,
): Promise<Seeded> {
  await installSceneProbe(page);
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Bracket");
  let version = 0;
  const add = async (title: string, feature: Record<string, unknown>) => {
    const made = await createFeature(page, token, part.id, {
      name: title,
      feature: { version: 1, ...feature },
      expected_tree_version: version,
    });
    version = made.tree_version;
    return made.feature.id;
  };
  const extrude = (profile: string, distance: number) => ({
    type: "extrude",
    params: {
      profile: { kind: "feature", feature_id: profile },
      distance_mm: distance,
      operation: "add",
      direction: "normal",
    },
  });
  const plateSketch = await add("Plate sketch", {
    type: "sketch",
    params: rectangleSketch(0, 0, 80, 60),
  });
  const plate = await add("Plate", extrude(plateSketch, 10));
  await add(name, subject(plate));
  const bossSketch = await add("Boss sketch", {
    type: "sketch",
    params: rectangleSketch(0, 0, 40, 60),
  });
  await add("Boss", extrude(bossSketch, 25));
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Failed", {
    timeout: 90_000,
  });
  await expect(page.getByTestId(`feature-error-${SUBJECT}`)).toHaveAttribute(
    "data-error-code",
    "subshape_unresolved",
  );
  return { partId: part.id, auth: { Authorization: `Bearer ${token}` } };
}

async function volume(page: Page, { partId, auth }: Seeded): Promise<number> {
  const response = await page.request.post(`/api/v1/parts/${partId}/evaluate`, {
    headers: auth,
  });
  expect(response.ok(), await response.text()).toBe(true);
  const body = (await response.json()) as { properties: { volume: number } };
  return body.properties.volume;
}

/** The part drawn whole: no edit's note, the stop back at the tip. */
async function expectWholePart(page: Page): Promise<void> {
  await expect(page.getByTestId("later-features-hidden")).toHaveCount(0);
  await expect(page.locator("[data-previewing]")).toHaveCount(0);
}

const lostFace = (plate: string) => ({
  type: "hole",
  params: {
    face: {
      kind: "subshape",
      feature_id: plate,
      subshape_type: "face",
      selector: {
        selector_version: 1,
        signature: {
          subshape_type: "face",
          surface: "plane",
          area_mm2: 987_654,
          centroid: { x: 500, y: 500, z: 500 },
          normal: { x: 0, y: 0, z: 1 },
        },
      },
    },
    position: { x: 60, y: 30, z: 500 },
    diameter_mm: 5,
    depth: { kind: "through_all" },
  },
});

const lostEdge = (plate: string) => ({
  type: "fillet",
  params: {
    radius_mm: 2,
    edges: {
      kind: "edges",
      refs: [
        {
          kind: "subshape",
          feature_id: plate,
          subshape_type: "edge",
          selector: {
            selector_version: 1,
            signature: {
              subshape_type: "edge",
              curve: "line",
              end_a: { x: 500, y: 500, z: 500 },
              end_b: { x: 533, y: 500, z: 500 },
              midpoint: { x: 516.5, y: 500, z: 500 },
              length_mm: 33,
            },
          },
        },
      ],
    },
  },
});

test("a hole's lost face is picked again on the plate, not on the later boss", async ({
  page,
}) => {
  const seeded = await seed(page, "Hole1", lostFace);
  await page.getByTestId(`feature-repick-face-${SUBJECT}`).click();
  await expect(page.getByTestId("hole-editor")).toBeVisible();
  await expect(page.getByTestId("later-features-hidden")).toHaveText(
    "Features after Hole1 are hidden while you edit it.",
  );

  // The plate's whole top face is offered, and nothing of the boss is.
  const nodes = page.locator('[data-testid^="plane-pick-face-"]');
  await expect(nodes).toHaveCount(6);
  const top = page.locator(
    '[data-testid^="plane-pick-face-"][aria-label*="centered at 40, 30, 10"]',
  );
  await expect(top).toHaveCount(1);
  await expect
    .poll(() => distinctCanvasColors(page), { timeout: 60_000 })
    .toBeGreaterThan(20);
  await waitForCameraStill(page);
  await withStableSessionEmail(page, () =>
    page.screenshot({ path: `${SHOTS}/hole-repick-1440.png` }),
  );

  // Cancel brings the boss back; the repair starts again from there.
  await page.getByTestId("hole-cancel").click();
  await expectWholePart(page);
  await page.getByTestId(`feature-repick-face-${SUBJECT}`).click();
  await top.click();
  await expect(page.getByTestId("hole-position-x")).toHaveValue("60");
  await page.getByTestId("hole-submit").click();

  await expect(page.getByTestId("hole-editor")).toHaveCount(0);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 60_000,
  });
  await expectWholePart(page);
  // A 5 mm bore through the 10 mm plate, clear of the boss.
  expect(await volume(page, seeded)).toBeCloseTo(
    WHOLE - Math.PI * 2.5 ** 2 * 10,
    3,
  );
});

test("a fillet's lost edge is picked again at its full length", async ({
  page,
}) => {
  const seeded = await seed(page, "Fillet1", lostEdge);
  await page.getByTestId(`feature-select-${SUBJECT}`).dblclick();
  await expect(page.getByTestId("fillet-editor")).toBeVisible();
  await expect(page.getByTestId("later-features-hidden")).toHaveText(
    "Features after Fillet1 are hidden while you edit it.",
  );
  await page.getByTestId("fillet-pick-clear").click();
  // The boss stands on half of this edge; at the fillet's step it is whole.
  const edge = page.locator(
    '[data-testid^="edge-pick-"][aria-label*="centered at 40, 0, 10 millimeters"]',
  );
  await expect(edge).toHaveCount(1, { timeout: 30_000 });
  await expectSeatsSettled(page, "before the re-pick");
  await edge.click();
  await page.getByTestId("fillet-submit").click();

  await expect(page.getByTestId("fillet-editor")).toHaveCount(0);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 60_000,
  });
  await expectWholePart(page);
  // The boss fills the rounding back in along its 40 mm; 40 mm of it stays.
  expect(await volume(page, seeded)).toBeCloseTo(
    WHOLE - (1 - Math.PI / 4) * 2 ** 2 * 40,
    3,
  );
});

test("a click the moment a re-pick opens again takes the face under it", async ({
  page,
}) => {
  // A sixth of the speed, with every pixel drawn in software.
  test.setTimeout(600_000);
  await seed(page, "Hole1", lostFace);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  const repick = page.getByTestId(`feature-repick-face-${SUBJECT}`);
  await repick.click();
  const top = page.locator(
    '[data-testid^="plane-pick-face-"][aria-label*="centered at 40, 30, 10"]',
  );
  await expect(top).toHaveCount(1, { timeout: 60_000 });
  await waitForCameraStill(page);
  // Between the top's mark and the right side's: a point of the plate's top
  // the boss never covers, so both bodies have a face under it.
  const side = page.locator(
    '[data-testid^="plane-pick-face-"][aria-label*="centered at 80, 30, 5"]',
  );
  const [a, b] = [await top.boundingBox(), await side.boundingBox()];
  if (a === null || b === null) throw new Error("the marks are not drawn");
  const at = {
    x: (a.x + b.x + a.width) / 2,
    y: (a.y + b.y + a.height) / 2,
  };

  // All of it is cached now, so the marks could be up before the mesh has
  // parsed, while the finished part is still drawn. The pointer does not wait:
  // it clicks from the first frame, and the first face taken must be the top.
  // Nothing else is asked of the page first: that alone would wait it out.
  for (let round = 0; round < 5; round += 1) {
    await page.getByTestId("hole-cancel").click();
    await expectWholePart(page);
    await waitForCameraStill(page);
    await page.mouse.move(at.x, at.y);
    await repick.evaluate((button: HTMLElement) => button.click());
    const face = page.getByTestId("hole-face");
    for (let tries = 0; tries < 200; tries += 1) {
      await page.mouse.click(at.x, at.y);
      if (!/500, 500, 500/.test((await face.textContent()) ?? "")) break;
    }
    await expect(face, `round ${round + 1}`).toContainText("40, 30, 10");
  }
});
