import { expect, test } from "./fixtures";
import {
  clickExport,
  closeOutput,
  outputButton,
  openOutput,
  pickDocumentAction,
} from "./header";

import { cameraPose, installSceneProbe } from "./invariants";
import { seedCube } from "./partSeed";
import {
  createPartViaApi,
  SCREENSHOT_DIR,
  seedSession,
  withStableSessionEmail,
} from "./support";

/**
 * The header (workspace redesign, slice 1): one Output button, a menu on the
 * document's name, the unit, and the account, by pointer, keyboard and finger.
 */

type Page = import("@playwright/test").Page;

async function openCube(page: Page, name = "Motor mount bracket") {
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, name);
  await seedCube(page, account.token, part.id);
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("part-export-status")).toHaveText("Ready", {
    timeout: 60_000,
  });
  return { token: account.token, partId: part.id };
}

test.describe("the header at 1280", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("Output is by keyboard, beside the view, and repeats the last format", async ({
    page,
  }) => {
    await openCube(page);
    const canvas = page.getByTestId("viewport").locator("canvas").first();
    const wide = (await canvas.boundingBox())!.width;
    await expect(page.getByTestId("body-inspector")).toBeVisible();
    // Twice: the browser must not take the key for its address bar.
    for (const by of ["Escape", "Control+e"]) {
      await page.keyboard.press("Control+e");
      await expect(page.getByTestId("part-export-again")).toBeFocused();
      // The view gives way, and the side panel with it.
      await expect
        .poll(async () => (await canvas.boundingBox())!.width)
        .toBe(wide - 288);
      await expect(page.getByTestId("body-inspector")).toBeHidden();
      await page.keyboard.press(by);
      await expect(page.getByTestId("output-drawer")).toHaveCount(0);
      await expect(outputButton(page)).toBeFocused();
      await expect(page.getByTestId("body-inspector")).toBeVisible();
    }

    const first = page.waitForEvent("download");
    await clickExport(page, "3mf");
    expect((await first).suggestedFilename()).toMatch(/\.3mf$/);
    await page.reload();
    await expect(page.getByTestId("part-export-status")).toHaveText("Ready", {
      timeout: 60_000,
    });
    // Also from a text field, where a browser listens for it too.
    await page.getByPlaceholder("Find in Motor mount bracket").click();
    await page.keyboard.press("Control+e");
    await expect(page.getByTestId("part-export-again")).toBeFocused();
    await expect(page.getByTestId("part-export-again")).toContainText(
      "Export 3MF again",
    );
    const again = page.waitForEvent("download");
    await page.keyboard.press("Enter");
    expect((await again).suggestedFilename()).toMatch(/\.3mf$/);
  });

  test("the camera stays where it is, and Parameters takes the side back", async ({
    page,
  }) => {
    await installSceneProbe(page);
    await openCube(page);
    await page.waitForTimeout(1_500);
    const before = await cameraPose(page);
    await openOutput(page);
    await page.waitForTimeout(800);
    expect(await cameraPose(page)).toEqual(before);
    await page.keyboard.press("=");
    await expect(page.getByTestId("output-drawer")).toHaveCount(0);
    await expect(page.getByTestId("panel-collapse-parameters")).toBeVisible();
  });

  test("an open command holds Export, and search still exports", async ({
    page,
  }) => {
    await openCube(page);
    await page.getByTestId("new-fillet").click();
    await page.keyboard.press("Control+e");
    await expect(page.getByTestId("part-export-held")).toHaveText(
      "Finish Fillet first",
    );
    await expect(page.getByTestId("output-drawer")).toHaveCount(0);
    await page.getByTestId("in-command-cancel").click();

    await page.keyboard.press("/");
    await page.keyboard.type("export stl");
    const file = page.waitForEvent("download");
    await page.keyboard.press("Enter");
    expect((await file).suggestedFilename()).toMatch(/\.stl$/);
  });

  test("the name is renamed in place, and a taken name is refused", async ({
    page,
  }) => {
    const { token } = await openCube(page);
    await createPartViaApi(page, token, "Taken");

    await pickDocumentAction(page, "document-rename");
    const field = page.getByTestId("document-name-input");
    await expect(field).toBeFocused();
    await field.fill("Thrown away");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("part-name")).toHaveText(
      "Motor mount bracket",
    );

    await pickDocumentAction(page, "document-rename");
    await field.fill("Taken");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("document-name-error")).toContainText(
      "already",
    );
    await field.fill("Mount, rev B");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("part-name")).toHaveText("Mount, rev B");
    await page.reload();
    await expect(page.getByTestId("part-name")).toHaveText("Mount, rev B");

    // A copy opens, under the name the server gave it.
    const before = page.url();
    await pickDocumentAction(page, "document-duplicate");
    await expect(page).not.toHaveURL(before);
    await expect(page.getByTestId("part-name")).toContainText("copy");
  });

  test("a long name leaves every control in the frame", async ({ page }) => {
    await openCube(page, "Left-hand motor mount bracket, ".repeat(6).trim());
    for (const id of [
      "document-menu",
      "part-export-button",
      "account-button",
    ]) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box, id).not.toBeNull();
      expect(box!.x + box!.width, id).toBeLessThanOrEqual(1280);
      expect(box!.height, id).toBeGreaterThanOrEqual(32);
    }
    await page.getByTestId("account-button").click();
    const menu = await page.getByRole("menu").boundingBox();
    expect(menu!.x + menu!.width).toBeLessThanOrEqual(1280);
  });

  test("the account menu reaches Add-ons, Settings and the shortcuts", async ({
    page,
  }) => {
    await openCube(page);
    const account = page.getByTestId("account-button");
    await expect(account).toHaveAccessibleName(/^Account .+@/);
    await account.click();
    await page.getByRole("menuitem", { name: "Keyboard shortcuts" }).click();
    await expect(page.getByTestId("shortcut-sheet")).toBeVisible();
    await page.keyboard.press("Escape");
    await account.click();
    // A second press closes it.
    await account.click();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await account.click();
    await page.getByRole("menuitem", { name: "Add-ons" }).click();
    await expect(page).toHaveURL(/\/settings\/add-ons$/);
    await page.getByTestId("account-button").click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/settings$/);
  });
});

test.describe("the unit, chosen faster than it is saved", () => {
  const unit = (page: Page) => page.getByTestId("document-unit-value");

  /** Down three times from mm, with every save held for a moment. */
  async function downThree(page: Page, document: string): Promise<void> {
    const slow = `**/api/v1/${document}`;
    await page.route(slow, async (route) => {
      if (route.request().method() === "PATCH") {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      await route.continue();
    });
    await expect(unit(page)).toHaveText("mm", { timeout: 60_000 });
    await page.getByTestId("document-unit").click();
    const select = page.getByTestId("document-unit-select");
    await expect(select).toBeFocused();
    for (let i = 0; i < 3; i += 1) await page.keyboard.press("ArrowDown");
    await expect(select).toHaveValue("in");
    await expect(select).toHaveAttribute("aria-busy", "false", {
      timeout: 30_000,
    });
    await expect(select).toHaveValue("in");
    await expect(unit(page)).toHaveText("in");
    await page.unroute(slow);
    await page.reload();
    await expect(unit(page)).toHaveText("in", { timeout: 60_000 });
  }

  test("a part ends on the last of three quick presses", async ({ page }) => {
    const { partId } = await openCube(page);
    await downThree(page, `parts/${partId}`);
  });

  test("an assembly does too", async ({ page }) => {
    const { token } = await seedSession(page);
    const made = await page.request.post("/api/v1/assemblies", {
      data: { name: "Frame" },
      headers: { Authorization: `Bearer ${token}` },
    });
    const { id } = (await made.json()) as { id: string };
    await page.goto(`/assemblies/${id}`);
    await downThree(page, `assemblies/${id}`);
  });

  test("a save that fails says so, and the unit stays", async ({ page }) => {
    const { partId } = await openCube(page);
    const down = `**/api/v1/parts/${partId}`;
    await page.route(down, (route) =>
      route.request().method() === "PATCH" ? route.abort() : route.continue(),
    );
    await page.getByTestId("document-unit").click();
    const select = page.getByTestId("document-unit-select");
    await select.selectOption("cm");
    const dialog = page.getByTestId("document-settings-dialog");
    await expect(dialog.getByRole("alert")).toContainText(
      "The unit was not saved. The server could not be reached.",
    );
    await expect(select).toHaveValue("mm");
    await expect(unit(page)).toHaveText("mm");
    await page.unroute(down);
    await select.selectOption("cm");
    await expect(unit(page)).toHaveText("cm");
    await expect(dialog.getByRole("alert")).toHaveCount(0);
  });
});

test.describe("the header by finger", () => {
  test.use({ hasTouch: true, viewport: { width: 1280, height: 800 } });

  test("a tap opens the name menu, and its settings change the unit", async ({
    page,
  }) => {
    await openCube(page);
    await page.getByTestId("document-menu").tap();
    await page.getByTestId("document-settings").tap();
    await expect(page.getByTestId("document-settings-dialog")).toBeVisible();
    await page.getByTestId("document-unit-select").selectOption("in");
    await expect(page.getByTestId("document-unit-value")).toHaveText("in");
    await page.getByTestId("document-settings-close").tap();
    await expect(page.getByTestId("prop-volume")).toContainText("in³");
    // The unit itself, and from there to what new documents start in.
    await page.getByTestId("document-unit").tap();
    await page.getByTestId("document-settings-new").tap();
    await expect(page).toHaveURL(/\/settings\/units$/);
    await expect(page.getByTestId("settings-new-document-unit")).toBeVisible();
  });
});

test("pictures: the Output drawer and the name menu", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCube(page);
  await openOutput(page);
  await withStableSessionEmail(page, () =>
    page.screenshot({ path: `${SCREENSHOT_DIR}/header-output-drawer.png` }),
  );
  await closeOutput(page);
  await page.getByTestId("document-menu").click();
  await withStableSessionEmail(page, () =>
    page.screenshot({ path: `${SCREENSHOT_DIR}/header-name-menu.png` }),
  );
});
