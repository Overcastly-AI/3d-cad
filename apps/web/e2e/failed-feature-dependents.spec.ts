import { expect, test, type Page } from "./fixtures";

import { createFeature, rectangleSketch } from "./partSeed";
import {
  createPartViaApi,
  distinctCanvasColors,
  SCREENSHOT_DIR,
  seedSession,
  withStableSessionEmail,
} from "./support";

/**
 * FAIL-STOPS-ALL: a failed feature stops only what needs it, as in SolidWorks
 * and Fusion 360 (docs/RESEARCH.md §38).
 *
 * An 80 x 60 x 10 plate whose boss fails (its sketch is open). The slot after
 * it needs only the plate, so it is cut: 48000 - 20 x 10 x 10 = 46000 mm³. The
 * corner rounds look for their edges on the whole body, which the boss would
 * have changed, so they wait and say so. An assembly and a drawing of the part
 * say it is not complete.
 */

const SHOTS = `${SCREENSHOT_DIR}/failed-feature-dependents`;

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
// Several evaluations and a drawing: 60 s is no headroom on a loaded machine.
test.setTimeout(240_000);

/** The body is on the canvas. Not `expectRenderedModel`: that one waits for "Up
 * to date", which a part with a failed feature must never say. */
async function expectDrawn(page: Page): Promise<void> {
  await expect
    .poll(() => distinctCanvasColors(page), { timeout: 60_000 })
    .toBeGreaterThan(20);
}

async function seedPlate(page: Page, token: string): Promise<string> {
  const part = await createPartViaApi(page, token, "Bracket");
  let version = 0;
  const add = async (name: string, feature: Record<string, unknown>) => {
    const made = await createFeature(page, token, part.id, {
      name,
      feature,
      expected_tree_version: version,
    });
    version = made.tree_version;
    return made.feature.id;
  };
  const extrude = (profile: string, operation: string, distance: number) => ({
    type: "extrude",
    version: 1,
    params: {
      profile: { kind: "feature", feature_id: profile },
      distance_mm: distance,
      operation,
      direction: "normal",
    },
  });
  const sketch = (params: unknown) => ({ type: "sketch", version: 1, params });
  const plate = await add(
    "Plate sketch",
    sketch(rectangleSketch(0, 0, 80, 60)),
  );
  await add("Plate", extrude(plate, "add", 10));
  const boss = await add(
    "Boss sketch",
    sketch({
      plane: { kind: "datum_plane", plane: "XY" },
      entities: [
        { id: "a", kind: "line", start: { x: 5, y: 5 }, end: { x: 25, y: 5 } },
        {
          id: "b",
          kind: "line",
          start: { x: 25, y: 5 },
          end: { x: 25, y: 25 },
        },
      ],
      constraints: [],
    }),
  );
  await add("Boss", extrude(boss, "add", 30));
  const slot = await add(
    "Slot sketch",
    sketch(rectangleSketch(50, 25, 20, 10)),
  );
  await add("Slot", extrude(slot, "cut", 10));
  await add("Corner rounds", {
    type: "fillet",
    version: 1,
    params: { edges: { kind: "axis_parallel", axis: "Z" }, radius_mm: 4 },
  });
  return part.id;
}

test("the tree marks what failed, what waits for it, and builds the rest", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  const partId = await seedPlate(page, token);
  await page.goto(`/parts/${partId}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Failed", {
    timeout: 60_000,
  });

  const rows = page.getByTestId("feature-row");
  await expect(rows).toHaveCount(7);
  await expect(page.getByTestId("feature-error-3")).toBeVisible();
  await expect(page.getByTestId("feature-dependents-note")).toHaveText(
    "1 feature waits for this one. Features that do not need it were built.",
  );
  // The slot does not need the boss.
  await expect(rows.nth(5).getByLabel("evaluation ok")).toBeVisible();
  await expect(page.getByTestId("feature-waiting-5")).toHaveCount(0);
  // The corner rounds do, and name it.
  await expect(page.getByTestId("feature-waiting-6")).toHaveText(
    "Waiting for Boss",
  );
  await expect(
    rows.nth(6).getByLabel("not built: Waiting for Boss"),
  ).toHaveText("WAIT");

  // Nothing calls the body the whole part.
  await expect(page.getByTestId("body-status")).toHaveText("Partial");
  await expect(page.getByTestId("partial-body-notice")).toContainText(
    "Showing the part without 2 features (Boss failed, 1 waits for it)",
  );
  await expect(page.getByTestId("part-export-notice")).toContainText(
    "The file leaves out 2 features (Boss failed, 1 waits for it)",
  );

  // The slot is in the body: 80 x 60 x 10 less 20 x 10 x 10.
  const response = await page.request.post(`/api/v1/parts/${partId}/evaluate`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await response.json()) as { properties: { volume: number } };
  expect(body.properties.volume).toBeCloseTo(46_000, 6);

  await expectDrawn(page);
  await page.mouse.move(1000, 860);
  await withStableSessionEmail(page, () =>
    page.screenshot({ path: `${SHOTS}/part-tree-1440.png` }),
  );
});

test("an assembly and its drawing say the part is not complete", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  const auth = { Authorization: `Bearer ${token}` };
  const partId = await seedPlate(page, token);
  const created = await page.request.post("/api/v1/assemblies", {
    data: { name: "Mount" },
    headers: auth,
  });
  const { id, doc_version } = (await created.json()) as {
    id: string;
    doc_version: number;
  };
  const added = await page.request.post(`/api/v1/assemblies/${id}/instances`, {
    data: {
      expected_version: doc_version,
      ref_document_id: partId,
      ref_document_kind: "part",
      name: "Bracket <1>",
      grounded: true,
    },
    headers: auth,
  });
  expect(added.ok(), await added.text()).toBe(true);

  await page.goto(`/assemblies/${id}`);
  await expect(page.getByTestId("instance-failed-part")).toContainText(
    "Bracket: 2 features were not built, so the part is not complete.",
    { timeout: 60_000 },
  );
  await expect(
    page.getByText("Partial · Bracket not complete").first(),
  ).toBeVisible();
  await expectDrawn(page);
  await withStableSessionEmail(page, () =>
    page.screenshot({ path: `${SHOTS}/assembly-1440.png` }),
  );

  await page.getByTestId("assembly-drawing").click();
  await expect(page).toHaveURL(/\/drawings\/[0-9a-f-]+\?source=/, {
    timeout: 30_000,
  });
  await page.getByTestId("drawing-autolayout").click();
  await expect(page.locator('[data-testid="drawing-view"]')).toHaveCount(4, {
    timeout: 60_000,
  });
  const row = page.locator(
    '[data-testid="sheet-issue-row"][data-issue-code="part_incomplete"]',
  );
  await expect(row).toHaveCount(1, { timeout: 30_000 });
  await expect(row).toContainText("Bracket: 2 features were not built");
  // The paper says so too: a print outlives the screen.
  await expect(
    page.getByText(
      "NOT COMPLETE: Features of Bracket were not built, so the assembly is not complete.",
    ),
  ).toBeVisible();
  await withStableSessionEmail(page, () =>
    page.screenshot({ path: `${SHOTS}/drawing-1440.png` }),
  );
  await row.getByTestId("sheet-issue-open-part").click();
  await expect(page).toHaveURL(new RegExp(`/parts/${partId}`));
});
