/** A bracket plate on the drawing sheet: making it, and finding its views, edges,
 * dimensions and title-block cells. Shared by the drawing specs. */
import { expect, type Locator, type Page } from "./fixtures";
import { quiet } from "./quiet";

export function plate(width: number) {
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

export async function createPlate(page: Page, token: string) {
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

/** A new drawing of the bracket plate, laid out and up to date. */
export async function layOutPlate(page: Page, token: string) {
  const part = await createPlate(page, token);
  await page.goto("/drawings");
  await page.getByTestId("create-drawing-name").fill("Bracket plate");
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
  await quiet(page);
  return part;
}

/** The top view's left-most / right-most vertical line pick. */
export async function sideEdge(page: Page, side: "left" | "right") {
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
export async function lowerLeftCentre(page: Page) {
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

export const dim = (page: Page, value: string) =>
  page.locator(
    `[data-testid="drawing-dimension"][data-dimension-value="${value}"]`,
  );

/** Click the value of the dimension that prints `value`: its properties open. */
export async function openDimension(page: Page, value: string) {
  await expect(dim(page, value)).toHaveCount(1, { timeout: 30_000 });
  const id = await dim(page, value).getAttribute("data-dimension-id");
  await page
    .locator(`[data-testid="dimension-grab"][data-dimension-id="${id}"]`)
    .click();
  await expect(page.getByTestId("dimension-properties")).toBeVisible();
  await expect(page.getByTestId("dimension-ghost")).toHaveCount(0);
}

export const cell = (page: Page, key: string) =>
  page.locator(`[data-testid="sheet-cell"][data-cell="${key}"]`);

export const blockText = (page: Page) =>
  page.getByTestId("drawing-title-block").locator("text").allTextContents();

/** A cutting line along x through a top-view hole centre. */
export async function cutThrough(page: Page, which: "lower" | "upper") {
  const c = await lowerLeftCentre(page);
  const picks = page.locator(
    '[data-testid="drawing-pick-centre"][data-view="top"]',
  );
  let y = c.y;
  if (which === "upper") {
    for (let i = 0; i < 4; i += 1) {
      const box = await picks.nth(i).boundingBox();
      if (box) y = Math.min(y, box.y + box.height / 2);
    }
  }
  await page.getByTestId("drawing-section-tool").click();
  await expect(page.getByTestId("section-line-tool")).toBeVisible();
  await page.mouse.click(c.x + 1, y + 1);
  await page.mouse.move(c.x + 150, y + 4, { steps: 4 });
  await expect(page.getByTestId("section-line-preview")).toHaveCount(1);
  await page.mouse.click(c.x + 150, y + 4);
}

export const labels = (page: Page) =>
  page
    .locator('[data-testid="drawing-view"][data-view="section"]')
    .getByTestId("drawing-view-label")
    .allTextContents();

/** The middle of something on the paper, in sheet millimetres (y down). Read in one
 * step, so a sheet that is resized to the window meanwhile cannot skew it. */
export async function centreMm(what: Locator) {
  return what.evaluate((node) => {
    const svg = node.closest('[data-testid="drawing-sheet"]') as SVGSVGElement;
    const box = node.getBoundingClientRect();
    const at = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2);
    const mm = at.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: mm.x, y: mm.y, perPx: 1 / svg.getScreenCTM()!.a };
  });
}
