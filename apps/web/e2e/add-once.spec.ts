/**
 * Something new whose reply was lost is there once, and one that another window
 * has undone since is not added again unasked.
 */
import { componentRow, setupTwoInstances, waitForSolved } from "./assemblyFlow";
import { expect, type Page, test } from "./fixtures";
import { createPlateWithHoleViaApi } from "./assemblyFlow";
import { api, cutAfterSaving, loseOneReply } from "./otherWindow";
import { createPartViaApi, seedSession } from "./support";

const SLOW = { timeout: 40_000 };

async function drawRectangle(page: Page) {
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Once");
  await page.goto(`/parts/${part.id}`);
  await page.getByTestId("new-sketch").click();
  await page.getByTestId("plane-XY").click();
  await expect(page.getByTestId("sketch-step")).toHaveText("On XY");
  await page.keyboard.press("r");
  await page.mouse.click(500, 320);
  await page.mouse.move(820, 520);
  await page.mouse.click(820, 520);
  await expect(page.getByTestId("sketch-save")).toContainText("4 entities");
  const { get, send } = api(page, token, `/parts/${part.id}`);
  const tree = () => get("/features");
  const cut = await cutAfterSaving(
    page,
    "**/api/v1/parts/*/features**",
    "POST",
  );
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-save-error")).toBeVisible(SLOW);
  await expect.poll(() => cut.saved, SLOW).toBe(1);
  expect((await tree()).features).toHaveLength(1);
  return { tree, send };
}

test("a new sketch is in the part once, after a reload too", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { tree } = await drawRectangle(page);
  await page.unrouteAll();
  await page.reload();
  await expect(page.getByTestId("sketch-draft-restored")).toBeVisible(SLOW);
  const save = page.getByTestId("sketch-save");
  await save.click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0, SLOW);
  expect((await tree()).features).toHaveLength(1);
});

test("a new sketch undone in another window is not added again unasked", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { tree, send } = await drawRectangle(page);
  await send("POST", "/undo", {
    expected_tree_version: (await tree()).tree_version,
  });
  await page.unrouteAll();
  const save = page.getByTestId("sketch-save");
  await save.click();
  await expect(page.getByTestId("sketch-save-error")).toContainText(
    "may be in it already",
    SLOW,
  );
  expect((await tree()).features).toHaveLength(0);
  await save.click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0, SLOW);
  expect((await tree()).features).toHaveLength(1);
});

test("a component copied is there once", async ({ page }) => {
  test.setTimeout(150_000);
  const { idB, token, assemblyId } = await setupTwoInstances(page);
  const { get } = api(page, token, `/assemblies/${assemblyId}`);
  const state = await loseOneReply(page, "**/copy", "POST");
  await (await componentRow(page, idB)).click();
  await page.keyboard.press("Control+d");
  await expect(page.getByTestId("instance-row")).toHaveCount(3, SLOW);
  expect(state.lost).toBe(1);
  await waitForSolved(page);
  expect((await get()).instances).toHaveLength(3);
  await expect(page.getByTestId("assembly-action-error")).toHaveCount(0);
});

test("a layout that broke off goes on where it stopped", async ({ page }) => {
  test.setTimeout(150_000);
  const { token } = await seedSession(page);
  const part = await createPlateWithHoleViaApi(page, token, "Plate");
  await page.goto("/drawings");
  await page.getByTestId("create-drawing-name").fill("Once");
  await page.getByTestId("create-drawing-submit").click();
  await page.getByTestId("drawing-open").first().click();
  await page.getByTestId("drawing-part-select").selectOption(part.id);
  const { get } = api(page, token, `/drawings/${page.url().split("/").pop()}`);
  const views = async () =>
    (await get()).sheets.map(
      (entry: { views: unknown[] }) => entry.views.length,
    );
  // The sheet and one view are answered; the second view is saved, unheard.
  const cut = await cutAfterSaving(page, "**/api/v1/drawings/*/**", "POST", 2);
  await page.route("**/api/v1/drawings/*", (route) =>
    cut.saved > 0 ? route.abort() : route.continue(),
  );
  await page.getByTestId("drawing-autolayout").click();
  await expect.poll(() => cut.saved, SLOW).toBe(1);
  await expect(page.getByTestId("drawing-action-error")).toBeVisible(SLOW);
  expect(await views()).toEqual([2]);
  await page.unrouteAll();
  await page.getByTestId("drawing-autolayout").click();
  await expect(page.getByTestId("drawing-sheet")).toBeVisible(SLOW);
  await expect.poll(views, SLOW).toEqual([4]);
});
