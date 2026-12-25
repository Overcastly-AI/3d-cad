import { expect, test, type Page } from "./fixtures";

import { createPartViaApi, SCREENSHOT_DIR, seedSession } from "./support";
import { showFeature } from "./partBrowser";

/**
 * PATTERN-GRID — a linear pattern in two directions with an instance skipped
 * by clicking its mark (SolidWorks' Direction 2 + Instances to Skip, Fusion's
 * Rectangular Pattern), several features in one pattern, and a circular
 * pattern turned about a cylindrical face's axis picked in the view.
 *
 * The tree is seeded over the API (a plate and the cuts it is patterned from);
 * every pattern step is a click a user makes. The proof is the evaluated
 * VOLUME, computed by hand below: a dialog that dropped a field would still
 * save and rebuild, and only the material removed says which layout landed.
 */

function rectangle(x0: number, y0: number, w: number, h: number) {
  const [x1, y1] = [x0 + w, y0 + h];
  return {
    plane: { kind: "datum_plane", plane: "XY" },
    entities: [
      {
        id: "e1",
        kind: "line",
        start: { x: x0, y: y0 },
        end: { x: x1, y: y0 },
      },
      {
        id: "e2",
        kind: "line",
        start: { x: x1, y: y0 },
        end: { x: x1, y: y1 },
      },
      {
        id: "e3",
        kind: "line",
        start: { x: x1, y: y1 },
        end: { x: x0, y: y1 },
      },
      {
        id: "e4",
        kind: "line",
        start: { x: x0, y: y1 },
        end: { x: x0, y: y0 },
      },
    ],
    constraints: [],
  };
}

function circle(cx: number, cy: number, radius: number) {
  return {
    plane: { kind: "datum_plane", plane: "XY" },
    entities: [{ id: "c1", kind: "circle", center: { x: cx, y: cy }, radius }],
    constraints: [],
  };
}

interface Seeded {
  partId: string;
  version: number;
}

async function post(
  page: Page,
  token: string,
  partId: string,
  version: number,
  name: string,
  feature: unknown,
): Promise<{ id: string; version: number }> {
  const response = await page.request.post(`/api/v1/parts/${partId}/features`, {
    data: { name, feature, expected_tree_version: version },
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok()) {
    throw new Error(
      `create ${name}: ${response.status()} ${await response.text()}`,
    );
  }
  const body = (await response.json()) as {
    feature: { id: string };
    tree_version: number;
  };
  return { id: body.feature.id, version: body.tree_version };
}

/** A sketch and its 10 mm extrude, `add` or `cut`. */
async function extrude(
  page: Page,
  token: string,
  seeded: Seeded,
  n: number,
  profile: unknown,
  operation: "add" | "cut",
): Promise<Seeded> {
  const sketch = await post(
    page,
    token,
    seeded.partId,
    seeded.version,
    `Sketch${n}`,
    {
      type: "sketch",
      version: 1,
      params: profile,
    },
  );
  const solid = await post(
    page,
    token,
    seeded.partId,
    sketch.version,
    `Extrude${n}`,
    {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketch.id },
        distance_mm: 10,
        operation,
        direction: "normal",
      },
    },
  );
  return { partId: seeded.partId, version: solid.version };
}

/** The evaluated body volume in mm³ (the inspector's mass-properties cell). */
async function volume(page: Page): Promise<number> {
  const text = await page.getByTestId("prop-volume").innerText();
  const match = text.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  return Number.parseFloat(match?.[0] ?? "NaN");
}

async function solved(page: Page): Promise<void> {
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 60_000,
  });
}

test.describe("pattern grid, skip and picked axis", () => {
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  // Three rebuilds of a seeded tree each, on a shared CI machine.
  test.setTimeout(180_000);

  test("a 3 x 2 grid of a pocket with one instance skipped", async ({
    page,
  }) => {
    const account = await seedSession(page);
    const part = await createPartViaApi(page, account.token, "Grid plate");
    let seeded: Seeded = { partId: part.id, version: 0 };
    seeded = await extrude(
      page,
      account.token,
      seeded,
      1,
      rectangle(0, 0, 100, 80),
      "add",
    );
    await extrude(
      page,
      account.token,
      seeded,
      2,
      rectangle(10, 10, 10, 10),
      "cut",
    );
    await page.goto(`/parts/${part.id}`);
    await solved(page);
    await expect(page.getByTestId("prop-volume")).toBeVisible({
      timeout: 30_000,
    });
    expect(await volume(page)).toBeCloseTo(79_000, 0);

    await page.getByTestId("new-pattern").click();
    await expect(page.getByTestId("pattern-editor")).toBeVisible();
    // The tip is a cut, so the pattern opens naming it (pattern-scope §1).
    await expect(page.getByTestId("pattern-scope-features")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByTestId("pattern-count").fill("3");
    await page.getByTestId("pattern-spacing").fill("25");
    await page.getByTestId("pattern-d2-on").click();
    await page.getByTestId("pattern-d2-count").fill("2");
    await page.getByTestId("pattern-d2-spacing").fill("30");

    // Five marks, one per instance but the seed; skip the far corner.
    const marks = page.locator('[data-testid^="pattern-instance-"]');
    await expect(marks).toHaveCount(5, { timeout: 20_000 });
    await page.getByTestId("pattern-instance-2-1").click();
    await expect(page.getByTestId("pattern-instance-2-1")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByTestId("pattern-skip-note")).toHaveText(
      "1 instance skipped.",
    );
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/pattern-grid/grid-skip-dialog.png`,
    });

    await page.getByTestId("pattern-submit").click();
    await solved(page);
    // Seed + 4 placed copies of a 10 x 10 x 10 pocket: 80 000 - 5 x 1 000.
    await expect
      .poll(() => volume(page), { timeout: 30_000 })
      .toBeCloseTo(75_000, 0);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/pattern-grid/grid-skip-result.png`,
    });

    // Re-open: the grid and the skip come back as authored. A double-click
    // edits; a single click only selects.
    await (await showFeature(page, 4)).dblclick();
    await expect(page.getByTestId("pattern-editor")).toBeVisible();
    await expect(page.getByTestId("pattern-d2-count")).toHaveValue("2");
    await expect(page.getByTestId("pattern-skip-note")).toHaveText(
      "1 instance skipped.",
    );
  });

  test("two features in one pattern, repeated together", async ({ page }) => {
    const account = await seedSession(page);
    const part = await createPartViaApi(page, account.token, "Two sources");
    let seeded: Seeded = { partId: part.id, version: 0 };
    seeded = await extrude(
      page,
      account.token,
      seeded,
      1,
      rectangle(0, 0, 100, 80),
      "add",
    );
    seeded = await extrude(
      page,
      account.token,
      seeded,
      2,
      rectangle(10, 10, 10, 10),
      "cut",
    );
    await extrude(page, account.token, seeded, 3, circle(15, 50, 5), "cut");
    await page.goto(`/parts/${part.id}`);
    await solved(page);

    await page.getByTestId("new-pattern").click();
    await expect(page.getByTestId("pattern-scope-list")).toBeVisible();
    await page.getByTestId("pattern-scope-feature-Extrude2").click();
    await expect(page.getByTestId("pattern-scope-features")).toHaveText(
      "2 features",
    );
    await page.getByTestId("pattern-count").fill("3");
    await page.getByTestId("pattern-spacing").fill("30");
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/pattern-grid/two-sources-dialog.png`,
    });
    await page.getByTestId("pattern-submit").click();
    await solved(page);
    // 80 000 - 3 x (1 000 + pi x 25 x 10).
    const expected = 80_000 - 3 * (1_000 + Math.PI * 250);
    await expect
      .poll(() => volume(page), { timeout: 30_000 })
      .toBeCloseTo(expected, 0);
  });

  test("a ring about a bore's axis, picked on its cylindrical face", async ({
    page,
  }) => {
    const account = await seedSession(page);
    const part = await createPartViaApi(page, account.token, "Ring plate");
    let seeded: Seeded = { partId: part.id, version: 0 };
    seeded = await extrude(
      page,
      account.token,
      seeded,
      1,
      rectangle(0, 0, 100, 80),
      "add",
    );
    seeded = await extrude(
      page,
      account.token,
      seeded,
      2,
      circle(50, 40, 10),
      "cut",
    );
    await extrude(
      page,
      account.token,
      seeded,
      3,
      rectangle(70, 35, 10, 10),
      "cut",
    );
    await page.goto(`/parts/${part.id}`);
    await solved(page);

    await page.getByTestId("new-pattern").click();
    await page.getByTestId("pattern-kind-circular").click();
    await page.getByTestId("pattern-count").fill("4");
    await page.getByTestId("pattern-axis-pick-button").click();
    // The bore is the only cylindrical face: one mark, at its axis.
    const faceMarks = page.locator('[data-testid^="pattern-axis-face-"]');
    await expect(faceMarks).toHaveCount(1, { timeout: 20_000 });
    await faceMarks.first().click();
    await expect(page.getByTestId("pattern-axis-chip")).toHaveText(
      "Ø20 cylindrical face",
    );
    await expect(page.getByTestId("pattern-axis-x")).toHaveCount(0);
    await expect(
      page.locator('[data-testid^="pattern-instance-"]'),
    ).toHaveCount(3);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/pattern-grid/ring-cylinder-axis-dialog.png`,
    });
    await page.getByTestId("pattern-submit").click();
    await solved(page);
    // 80 000 - pi x 100 x 10 - 4 x 1 000 (the quarter turns stay square).
    const expected = 80_000 - Math.PI * 1_000 - 4_000;
    await expect
      .poll(() => volume(page), { timeout: 30_000 })
      .toBeCloseTo(expected, 0);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/pattern-grid/ring-cylinder-axis-result.png`,
    });
  });
});
