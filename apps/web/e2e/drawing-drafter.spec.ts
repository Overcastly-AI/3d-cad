import { expect, test, type Page } from "./fixtures";

import { clickHoleRim, seedSession } from "./support";

/**
 * DRAWINGS-DRAFTER (benchmark 2026-12 items 8 and 9), end to end: a drafter
 * dimensions a bracket plate for a machinist and adds an off-origin section.
 *
 * The part is a W x 60 x 10 plate with four Ø9 holes 10 mm in from each
 * corner. On its top view:
 *
 *  - left edge -> right edge ("Distance to edge") is the OVERALL width W,
 *    drawn outside the part and stamped "100" (ISO 129 default: no ".000");
 *  - a hole's "Hole callout" reads "4X Ø9 THRU" (four equal through holes);
 *  - the Section tool, clicked inside the lower-left hole and dragged to the
 *    right, cuts on the plane y = 10 (not an origin plane), adds SECTION A-A
 *    to the same sheet with its cutting line, arrows and letters on the top
 *    view, and hatches the cut;
 *  - after the one-number edit W 100 -> 120 every value follows: "120", the
 *    callout, and the section still cuts through the hole.
 */

const SHOTS = "../../docs/screenshots/drawings-drafter";

test.use({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });

function plate(width: number) {
  const pts: [number, number][] = [
    [0, 0],
    [width, 0],
    [width, 60],
    [0, 60],
  ];
  const hole = (id: string, x: number, y: number) => ({
    id,
    kind: "circle",
    construction: false,
    center: { x, y },
    radius: 4.5,
  });
  return {
    entities: [
      ...pts.map((p, i) => {
        const next = pts[(i + 1) % pts.length] as [number, number];
        return {
          id: `e${i + 1}`,
          kind: "line",
          construction: false,
          start: { x: p[0], y: p[1] },
          end: { x: next[0], y: next[1] },
        };
      }),
      hole("h1", 10, 10),
      hole("h2", width - 10, 10),
      hole("h3", width - 10, 50),
      hole("h4", 10, 50),
    ],
    constraints: [],
  };
}

async function createPlate(page: Page, token: string) {
  const auth = { Authorization: `Bearer ${token}` };
  const part = await page.request.post("/api/v1/parts", {
    data: { name: "Bracket plate" },
    headers: auth,
  });
  expect(part.ok()).toBe(true);
  const partId = ((await part.json()) as { id: string }).id;
  const sketch = await page.request.post(`/api/v1/parts/${partId}/features`, {
    data: {
      name: "Sketch1",
      feature: {
        type: "sketch",
        version: 1,
        params: { plane: { kind: "datum_plane", plane: "XY" }, ...plate(100) },
      },
      expected_tree_version: 0,
    },
    headers: auth,
  });
  expect(sketch.ok()).toBe(true);
  const sk = (await sketch.json()) as {
    feature: { id: string };
    tree_version: number;
  };
  const extrude = await page.request.post(`/api/v1/parts/${partId}/features`, {
    data: {
      name: "Extrude1",
      feature: {
        type: "extrude",
        version: 1,
        params: {
          profile: { kind: "feature", feature_id: sk.feature.id },
          distance_mm: 10,
          operation: "add",
          direction: "normal",
        },
      },
      expected_tree_version: sk.tree_version,
    },
    headers: auth,
  });
  expect(extrude.ok()).toBe(true);
  const ex = (await extrude.json()) as { tree_version: number };
  return { id: partId, sketchId: sk.feature.id, treeVersion: ex.tree_version };
}

async function resize(
  page: Page,
  token: string,
  part: { id: string; sketchId: string; treeVersion: number },
  width: number,
) {
  const response = await page.request.patch(
    `/api/v1/parts/${part.id}/features/${part.sketchId}`,
    {
      data: {
        feature: {
          type: "sketch",
          version: 1,
          params: {
            plane: { kind: "datum_plane", plane: "XY" },
            ...plate(width),
          },
        },
        expected_tree_version: part.treeVersion,
      },
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  expect(response.ok()).toBe(true);
}

/** The top view's left-most / right-most vertical line pick. */
async function sideEdge(page: Page, side: "left" | "right") {
  const edges = page.locator(
    '[data-testid="drawing-pick-edge"][data-view="top"][data-primitive="line"]',
  );
  const count = await edges.count();
  let best = 0;
  let bestX = side === "left" ? Infinity : -Infinity;
  for (let i = 0; i < count; i += 1) {
    const box = await edges.nth(i).boundingBox();
    if (!box || box.height <= box.width) continue;
    const x = box.x + box.width / 2;
    if (side === "left" ? x < bestX : x > bestX) {
      bestX = x;
      best = i;
    }
  }
  return edges.nth(best);
}

/** The top view's lower-left hole centre (screen px). */
async function lowerLeftCentre(page: Page) {
  const picks = page.locator(
    '[data-testid="drawing-pick-centre"][data-view="top"]',
  );
  await expect(picks).toHaveCount(4, { timeout: 30_000 });
  let best: { x: number; y: number } | null = null;
  for (let i = 0; i < 4; i += 1) {
    const box = await picks.nth(i).boundingBox();
    if (!box) continue;
    const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    if (best === null || c.x - c.y < best.x - best.y) best = c;
  }
  return best!;
}

const dim = (page: Page, value: string) =>
  page.locator(
    `[data-testid="drawing-dimension"][data-dimension-value="${value}"]`,
  );

test("dimension the bracket for a machinist and cut an off-origin section", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const account = await seedSession(page);
  const part = await createPlate(page, account.token);

  await page.goto("/drawings");
  await page.getByTestId("create-drawing-name").fill("Bracket - machinist");
  await page.getByTestId("create-drawing-submit").click();
  await page
    .getByTestId("drawing-row")
    .first()
    .getByTestId("drawing-open")
    .click();
  await page.getByTestId("drawing-part-select").selectOption(part.id);
  await page.getByTestId("drawing-autolayout").click();
  await expect(page.getByTestId("drawing-sheet")).toBeVisible({
    timeout: 30_000,
  });

  // 1) Overall width: left edge -> right edge, the Fusion/SolidWorks way.
  await (await sideEdge(page, "left")).click();
  await page.getByTestId("dimension-type-start_edge_to_edge").click();
  await (await sideEdge(page, "right")).click();
  await page.getByTestId("dimension-type-edge_to_edge").click();
  await page.keyboard.press("Enter");
  await expect(dim(page, "100")).toHaveCount(1, { timeout: 30_000 });

  // 2) Hole callout on one of the four Ø9 holes.
  const rim = page
    .locator(
      '[data-testid="drawing-pick-edge"][data-view="top"][data-primitive="circle"]',
    )
    .first();
  await clickHoleRim(rim);
  await page.getByTestId("dimension-type-hole_callout").click();
  await page.keyboard.press("Enter");
  await expect(dim(page, "4X Ø9 THRU")).toHaveCount(1, { timeout: 30_000 });
  await expect(
    page.locator(
      '[data-testid="dimension-row"] [data-testid="dimension-row-value"]',
      { hasText: "4X Ø9 THRU" },
    ),
  ).toHaveCount(1);

  // 3) Section: click inside the lower-left hole (snaps to its centre), then
  //    to the right — a horizontal cutting line on y = 10.
  const centre = await lowerLeftCentre(page);
  await page.getByTestId("drawing-section-tool").click();
  await expect(page.getByTestId("section-line-tool")).toBeVisible();
  await page.mouse.move(centre.x + 1, centre.y + 1);
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(centre.x + 150, centre.y + 4, { steps: 4 });
  // A horizontal line has a zero-height box, so count it rather than "visible".
  await expect(page.getByTestId("section-line-preview")).toHaveCount(1);
  await page.mouse.down();
  await page.mouse.up();

  const section = page.locator(
    '[data-testid="drawing-view"][data-view="section"]',
  );
  await expect(section).toHaveCount(1, { timeout: 30_000 });
  await expect(section).toHaveAttribute("data-view-error", "false");
  await expect(section.getByTestId("drawing-hatch")).toHaveCount(1);
  await expect(section.getByTestId("drawing-view-label")).toHaveText(
    "SECTION A-A",
  );
  const line = page.locator(
    '[data-testid="drawing-section-line"][data-view="top"][data-label="A"]',
  );
  await expect(line).toHaveCount(1);
  await expect(line.getByTestId("drawing-section-letter")).toHaveCount(2);

  await page.mouse.move(20, 980);
  await page.screenshot({ path: `${SHOTS}/bracket-dimensioned-section.png` });

  // 4) The one-number edit: W 100 -> 120. Every value follows the model.
  await resize(page, account.token, part, 120);
  await page.getByTestId("drawing-reproject").click();
  await expect(dim(page, "120")).toHaveCount(1, { timeout: 30_000 });
  await expect(dim(page, "4X Ø9 THRU")).toHaveCount(1);
  await expect(
    page.locator('[data-testid="drawing-dimension"][data-dimension-error]'),
  ).toHaveCount(0);
  await expect(section).toHaveAttribute("data-view-error", "false");
  await expect(line).toHaveCount(1);

  await page.mouse.move(20, 980);
  await page.screenshot({ path: `${SHOTS}/bracket-after-edit.png` });
});
