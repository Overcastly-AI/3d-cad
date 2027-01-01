import { expect, test, type Page } from "./fixtures";

import { cameraPose, installSceneProbe } from "./invariants";
import { featureRow, showFeature, toggleSuppressed } from "./partBrowser";
import { createFeature, rectangleSketch } from "./partSeed";
import { createPartViaApi, SCREENSHOT_DIR, seedSession } from "./support";

/**
 * THE PART BEFORE A STEP (docs/design/timeline, A-7): resting on a step of the
 * timeline draws the earlier part and what the step added or cut, from the real
 * kernel. A 40 x 40 block `H` tall, then a 10 x 10 slot cut through it.
 */
const SETTLE = { timeout: 60_000 };

async function openBlock(page: Page): Promise<string> {
  const { token } = await seedSession(page);
  const { id } = await createPartViaApi(page, token, "Slotted block");
  const headers = { Authorization: `Bearer ${token}` };
  const parameter = await page.request.put(`/api/v1/parts/${id}/parameters`, {
    headers,
    data: {
      parameters: [
        {
          id: "7d0c5a3e-0000-4000-8000-000000000001",
          name: "H",
          expression: "20",
          unit: "length",
        },
      ],
      expected_tree_version: 0,
    },
  });
  expect(parameter.ok(), await parameter.text()).toBe(true);
  let version = ((await parameter.json()) as { tree_version: number })
    .tree_version;
  const add = async (name: string, feature: unknown) => {
    const made = await createFeature(page, token, id, {
      name,
      feature,
      expected_tree_version: version,
    });
    version = made.tree_version;
    return made.feature.id;
  };
  const extrude = async (
    name: string,
    box: [number, number, number, number],
    params: object,
    expressions?: Record<string, string>,
  ) => {
    const profile = await add(`${name} outline`, {
      type: "sketch",
      version: 1,
      params: rectangleSketch(...box),
    });
    await add(name, {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: profile },
        distance_mm: 20,
        direction: "normal",
        ...params,
      },
      ...(expressions === undefined ? {} : { expressions }),
    });
  };
  await extrude(
    "Block",
    [0, 0, 40, 40],
    { operation: "add", merge: true },
    { "/distance_mm": "H" },
  );
  await extrude("Slot", [15, 15, 10, 10], {
    operation: "cut",
    merge: true,
    extent: "through_all",
  });
  await page.goto(`/parts/${id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", SETTLE);
  return id;
}

const viewport = (page: Page) => page.getByTestId("viewport");
const step = (page: Page, name: string) =>
  page.locator(`[data-chip][aria-label^="${name} — "]`);
const drawn = (page: Page, what: string) =>
  expect(viewport(page)).toHaveAttribute("data-step-shape", what, SETTLE);
const nothingDrawn = (page: Page) =>
  expect(viewport(page)).not.toHaveAttribute("data-step-shape");

test.describe("the part before a step", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.setTimeout(180_000);

  test("is drawn while the pointer rests on the step, and changes nothing", async ({
    page,
  }) => {
    const writes: string[] = [];
    page.on("request", (request) => {
      if (!["GET", "HEAD"].includes(request.method()))
        writes.push(`${request.method()} ${request.url()}`);
    });
    await installSceneProbe(page);
    await openBlock(page);
    await page.waitForTimeout(500);
    const pose = await cameraPose(page);
    writes.length = 0;

    await step(page, "Slot").hover();
    await drawn(page, "before removed");
    const card = page.getByTestId("timeline-card");
    await expect(card).toContainText("Removes 2,000 mm³");
    await page.screenshot({ path: `${SCREENSHOT_DIR}/step-shape-cut.png` });
    // The first step has nothing before it.
    await step(page, "Block").hover();
    await drawn(page, "added");
    await expect(card).toContainText("Adds 32,000 mm³");

    await page.mouse.move(700, 400);
    await nothingDrawn(page);
    await page.waitForTimeout(300);
    expect(await cameraPose(page)).toEqual(pose);
    await expect(page.getByTestId("timeline-position")).toHaveText("2 steps");
    expect(writes.filter((url) => url.includes("/parts/"))).toEqual([]);
  });

  test("is the new shape after a parameter changes", async ({ page }) => {
    await openBlock(page);
    const card = page.getByTestId("timeline-card");
    await step(page, "Slot").hover();
    await drawn(page, "before removed");
    await expect(card).toContainText("Removes 2,000 mm³");
    const old = await viewport(page).getAttribute("data-step-shape-before");
    expect(old).toBeTruthy();

    await page.getByTestId("parameters-tool").click();
    const value = page
      .locator('[data-testid="parameter-row"][data-name="H"]')
      .getByTestId("parameter-expression");
    await value.fill("50");
    await value.press("Enter");
    // Straight to the step, while the part is still being built.
    await step(page, "Slot").hover();
    await expect(card).toContainText("Removes 5,000 mm³", SETTLE);
    await drawn(page, "before removed");
    await expect(viewport(page)).not.toHaveAttribute(
      "data-step-shape-before",
      old!,
    );
    await step(page, "Block").hover();
    await expect(card).toContainText("Adds 80,000 mm³", SETTLE);

    // And back again, by undo, with the pointer resting on the step.
    await step(page, "Slot").hover();
    await expect(card).toContainText("Removes 5,000 mm³", SETTLE);
    await value.evaluate((cell) => (cell as HTMLElement).blur());
    await page.keyboard.press("Control+z");
    await expect(card).toContainText("Removes 2,000 mm³", SETTLE);
    await expect(viewport(page)).toHaveAttribute(
      "data-step-shape-before",
      old!,
    );
  });

  test("is only the earlier part for a suppressed step, and gone with a deleted one", async ({
    page,
  }) => {
    await openBlock(page);
    await toggleSuppressed(page, 3);
    await expect(featureRow(page, 3)).toHaveAttribute(
      "data-suppressed",
      "true",
      SETTLE,
    );
    await step(page, "Slot").hover();
    await drawn(page, "before");
    await expect(page.getByTestId("timeline-card")).toContainText("Suppressed");
    await expect(page.getByTestId("timeline-card-removed")).toHaveCount(0);

    // Deleted elsewhere: this page still shows it, and the server says 404.
    await page.mouse.move(700, 400);
    await nothingDrawn(page);
    await page.route("**/features/*/shape?*", (route) =>
      route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "not_found", message: "Feature not found." },
        }),
      }),
    );
    const refused = page.waitForResponse(
      (response) =>
        response.url().includes("/shape?") && response.status() === 404,
    );
    await step(page, "Block").hover();
    await refused;
    await page.waitForTimeout(300);
    await nothingDrawn(page);
    await expect(page.getByTestId("timeline-card")).toContainText(
      "Extrude 20 mm, add",
    );
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("is switched off in Settings", async ({ page }) => {
    const id = await openBlock(page);
    await page.goto("/settings");
    const saved = page.waitForResponse(
      (response) =>
        response.url().includes("settings") &&
        response.request().method() !== "GET",
    );
    await page.getByTestId("settings-step-shape-off").click();
    expect((await saved).ok()).toBe(true);
    await page.goto(`/parts/${id}`);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", SETTLE);
    const asked: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/shape?")) asked.push(request.url());
    });
    await step(page, "Slot").hover();
    await expect(page.getByTestId("timeline-card")).toContainText(
      "through all",
    );
    await page.waitForTimeout(1500);
    expect(asked).toEqual([]);
    await nothingDrawn(page);
  });
});

test.describe("the part before a step, by finger", () => {
  test.use({ hasTouch: true, viewport: { width: 1280, height: 800 } });
  test.setTimeout(180_000);

  test("a step held for half a second shows it, until the next touch", async ({
    page,
  }) => {
    await openBlock(page);
    await showFeature(page, 1);
    const box = (await step(page, "Slot").boundingBox())!;
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
    });
    await page.waitForTimeout(700);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(page.getByTestId("tree-ctx-suppress")).toBeVisible();
    await drawn(page, "before removed");
    await page.touchscreen.tap(640, 300);
    await nothingDrawn(page);
  });
});
