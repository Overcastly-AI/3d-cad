import { turnOnAddons } from "./addons";
import { expectSolved, expectTable, openCutList } from "./buildFlow";
import { expect, test, type Page } from "./fixtures";
import { clickExport } from "./header";
import { showFeature } from "./partBrowser";
import { createFeature } from "./partSeed";
import { createPartViaApi, SCREENSHOT_DIR, seedSession } from "./support";

/**
 * ADD-ONS (docs/design/workspace-redesign, slice 2): Construction and Cabinets
 * are off for a new user, a switch in Settings puts them in the toolbar and
 * the search on every computer, and a part that already has a wall works the
 * same whatever the switch says.
 */

test.use({
  viewport: { width: 1440, height: 900 },
  // Committed pictures are taken at twice the size (docs/screenshots).
  deviceScaleFactor: process.env["UPDATE_SCREENSHOTS"] === undefined ? 1 : 2,
});
test.describe.configure({ timeout: 240_000 });

async function search(page: Page, text: string): Promise<void> {
  await page.keyboard.press("/");
  await expect(page.getByTestId("command-search-input")).toBeFocused();
  await page.keyboard.type(text);
}

test("Construction is off until its switch is on, then on every computer", async ({
  page,
  browser,
}) => {
  const { token, user } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Motor mount");
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("new-sketch")).toBeEnabled();

  // No Build group. Sheet metal and the cut list are standard.
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("build-tools")).toHaveCount(0);
  await expect(page.getByTestId("new-base-flange")).toBeVisible();
  await expect(page.getByTestId("cut-list-tool")).toBeVisible();
  await expect(page.getByTestId("addon-offer")).toHaveCount(0);
  await page.screenshot({ path: `${SCREENSHOT_DIR}/add-ons/ribbon.png` });

  // The search does not run Wall; it says where Wall is.
  await search(page, "wall");
  await expect(page.getByTestId("command-search-addon")).toContainText(
    "Wall is in the Construction add-on.",
  );
  await expect(page.getByTestId("command-plugin-loft.wall")).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Settings > Add-ons.
  await page.goto("/settings");
  await page.getByTestId("settings-nav-add-ons").click();
  const construction = page.getByRole("switch", { name: "Construction" });
  const cabinets = page.getByRole("switch", { name: "Cabinets" });
  await expect(construction).toHaveAttribute("aria-checked", "false");
  await expect(cabinets).toHaveAttribute("aria-checked", "false");
  await page.screenshot({ path: `${SCREENSHOT_DIR}/add-ons/settings.png` });
  const saved = page.waitForResponse(
    (r) => r.url().endsWith("/addons/construction") && r.ok(),
  );
  await construction.click();
  await expect(construction).toHaveAttribute("aria-checked", "true");
  await expect(cabinets).toHaveAttribute("aria-checked", "false");
  await saved;

  // Another computer: a browser that shares nothing but the account.
  const elsewhere = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    viewport: { width: 1440, height: 900 },
  });
  const other = await elsewhere.newPage();
  await other.addInitScript(
    ({ key, value }) => window.localStorage.setItem(key, value),
    {
      key: await page.evaluate(() =>
        Object.keys(localStorage).find((k) => k.includes("session"))!,
      ),
      value: JSON.stringify({ token, user }),
    },
  );
  await other.goto(`/parts/${part.id}`);
  await expect(other.getByTestId("plugin-tool-loft.wall")).toBeEnabled({
    timeout: 30_000,
  });
  await expect(other.getByTestId("plugin-tool-loft.deck")).toBeVisible();
  await other.getByTestId("build-more").click();
  await expect(other.getByTestId("plugin-tool-loft.roof")).toBeVisible();
  await expect(other.getByTestId("plugin-tool-loft.cabinets")).toHaveCount(0);
  await other.keyboard.press("Escape");
  await search(other, "wall");
  await expect(other.getByTestId("command-plugin-loft.wall")).toBeVisible();
  await expect(other.getByTestId("command-search-addon")).toHaveCount(0);
  await other.keyboard.press("Enter");
  await expect(other.getByTestId("plugin-editor")).toContainText("New Wall");
  await elsewhere.close();
});

test("the search's Turn on puts the tool in reach at once", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Kitchen");
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("new-sketch")).toBeEnabled();
  await search(page, "cabinets");
  const line = page.getByTestId("command-search-addon");
  await line.getByRole("button", { name: "Turn on" }).press("Enter");
  await expect(page.getByTestId("command-plugin-loft.cabinets")).toBeVisible();
  await expect(line).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("plugin-tool-loft.cabinets")).toBeVisible();
  await expect(page.getByTestId("plugin-tool-loft.wall")).toHaveCount(0);
});

test("a part with a wall opens, edits, lists cuts and exports with the add-on off", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  const created = await page.request.post("/api/v1/parts", {
    data: { name: "Shed front wall", length_unit: "in" },
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const part = (await created.json()) as { id: string };
  await createFeature(page, token, part.id, {
    name: "Front wall",
    feature: {
      type: "custom",
      version: 1,
      params: {
        plugin_id: "loft.wall",
        plugin_version: "1.0.0",
        inputs: { length_mm: 3657.6 },
      },
    },
    expected_tree_version: 0,
  });
  await page.goto(`/parts/${part.id}`);
  await expectSolved(page);

  // One quiet offer; the close button answers it for good.
  const offer = page.getByTestId("addon-offer");
  await expect(offer).toContainText("This part uses Construction tools.");
  await expect(page.getByTestId("build-tools")).toHaveCount(0);
  const saved = page.waitForResponse(
    (r) => r.url().endsWith("/addons/construction") && r.ok(),
  );
  await page.getByTestId("addon-offer-dismiss").click();
  await expect(offer).toHaveCount(0);
  await saved;
  await page.reload();
  await expectSolved(page);
  await page.waitForLoadState("networkidle");
  await expect(offer).toHaveCount(0);

  // The row keeps its menu, and Edit opens the wall's own form.
  const wall = await showFeature(page, 0);
  await wall.click({ button: "right" });
  await expect(page.getByTestId("tree-ctx-suppress")).toBeVisible();
  await page.keyboard.press("Escape");
  await wall.dblclick();
  const editor = page.getByTestId("plugin-editor");
  await expect(editor).toContainText("Edit Wall");
  const spacing = page.getByTestId("plugin-input-stud_spacing_mm");
  await expect(spacing).toHaveValue("16");
  await spacing.fill("24");
  await page.getByTestId("plugin-submit").click();
  await expect(editor).toBeHidden({ timeout: 30_000 });
  await expectSolved(page);

  await openCutList(page);
  await expectTable(
    page,
    [
      ["Stud", "7", "92.625", "8 ft"],
      ["Top plate", "2", "144", "12 ft"],
      ["Bottom plate", "1", "144", "12 ft"],
    ],
    "10",
  );
  const download = page.waitForEvent("download", { timeout: 60_000 });
  await clickExport(page, "step");
  expect((await download).suggestedFilename()).toMatch(/\.step$/);

  // Turning the add-on on brings the tools; the part has not moved.
  await turnOnAddons(page, token, "construction");
  await page.reload();
  await expect(page.getByTestId("plugin-tool-loft.wall")).toBeEnabled({
    timeout: 30_000,
  });
  await expectSolved(page);
  await openCutList(page);
  await expect(page.getByTestId("cut-list-total")).toHaveText("10");
});

test("House set says it is in Construction, and Turn on brings it to the sheet", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Hand-modeled house");
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("new-sketch")).toBeEnabled();
  await search(page, "house set");
  await expect(page.getByTestId("command-search-addon")).toContainText(
    "House set is in the Construction add-on.",
  );
  await page.keyboard.press("Escape");

  const created = await page.request.post("/api/v1/drawings", {
    data: { name: "House sheets" },
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const drawing = (await created.json()) as { id: string };
  await page.goto(`/drawings/${drawing.id}`);
  await page.getByTestId("drawing-part-select").selectOption(part.id);
  await expect(page.getByTestId("drawing-house-set")).toHaveCount(0);

  // The first save is refused: the row is back, and the page says why.
  await page.route("**/api/v1/addons/construction", (route) => route.abort());
  await page.getByTestId("drawing-sheet-more").click();
  await page
    .getByRole("menuitem", { name: "House set is in Construction. Turn on" })
    .click();
  await expect(page.getByTestId("drawing-action-error")).toContainText(
    "Construction could not be turned on. Try again.",
  );
  await page.unroute("**/api/v1/addons/construction");
  await page.getByTestId("drawing-sheet-more").click();
  await page.getByTestId("drawing-house-set-elsewhere").click();
  await expect(page.getByTestId("drawing-house-set")).toBeFocused();
  await expect(page.getByTestId("drawing-action-error")).toHaveCount(0);
  await expect(page.getByTestId("drawing-house-set-elsewhere")).toHaveCount(0);
});

test("add-ons that cannot be loaded are said, and Try again brings the tools", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  await turnOnAddons(page, token, "construction");
  const part = await createPartViaApi(page, token, "Shed");
  await page.route("**/api/v1/addons", (route) => route.abort());
  await page.goto(`/parts/${part.id}`);
  const failed = page.getByTestId("addons-load-failed");
  await expect(failed).toContainText("Add-ons couldn't be loaded.", {
    timeout: 30_000,
  });
  await search(page, "wall");
  await expect(page.getByTestId("command-search-addon")).toContainText(
    "Add-ons couldn't be loaded.",
  );
  await page.keyboard.press("Escape");
  await page.unroute("**/api/v1/addons");
  await failed.getByRole("button", { name: "Try again" }).press("Enter");
  await expect(page.getByTestId("plugin-tool-loft.wall")).toBeEnabled();
  await expect(failed).toHaveCount(0);
  await expect(page.locator('[role="treeitem"]:focus')).toHaveCount(1);
});
