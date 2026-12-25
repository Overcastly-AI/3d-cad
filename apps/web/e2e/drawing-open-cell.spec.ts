import { cell, layOutPlate } from "./drawingBench";
import { expect, test, type Page } from "./fixtures";
import { seedSession } from "./support";

/**
 * A revision cell open while the sheet is drawn again. The new sheet's picks are
 * held back, as on a big part, so the old sheet is still up when the cell is
 * clicked: the text goes to the revision that was clicked, or back to the user.
 */

const TEXT = "second, holes moved";
const rows = (page: Page) => page.getByTestId("revision-row");
const editor = (page: Page) => page.getByTestId("sheet-cell-editor");
const print = (page: Page) => page.getByTestId("drawing-revision-table");

async function add(page: Page, text: string, count: number) {
  await page.getByTestId("revision-description").fill(text);
  await page.getByTestId("revision-add").click();
  await expect(rows(page)).toHaveCount(count);
}

/** A sheet with these revisions, and the next one's picks held until released. */
async function sheetWith(page: Page, revisions: string[]) {
  const account = await seedSession(page);
  await layOutPlate(page, account.token);
  for (const [i, text] of revisions.entries()) {
    await add(page, text, i + 1);
    await expect(cell(page, `revision:${i}:description`)).toHaveCount(1, {
      timeout: 30_000,
    });
  }
  await page.waitForLoadState("networkidle");
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/drawing/evaluate", async (route) => {
    await held;
    await route.continue();
  });
  return () => release();
}

test("an open revision cell stays with its revision", async ({ page }) => {
  const release = await sheetWith(page, ["first", "second", "third"]);
  await page.getByTestId("revision-remove").first().click();
  await expect(rows(page)).toHaveCount(2);
  await cell(page, "revision:1:description").click();
  await editor(page).fill(TEXT);
  release();
  await expect(cell(page, "revision:2:description")).toHaveCount(0, {
    timeout: 30_000,
  });
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveValue(TEXT);
  const at = (await editor(page).boundingBox())!;
  const second = (await cell(page, "revision:0:description").boundingBox())!;
  expect(at.y).toBeCloseTo(second.y, 0);

  // Tab goes on in the same row.
  await editor(page).press("Tab");
  await expect(editor(page)).toHaveAttribute("aria-label", "Revision date");
  await editor(page).fill("2026-12-21");
  await editor(page).press("Enter");
  await expect(print(page)).toContainText(`B${TEXT}2026-12-21`, {
    timeout: 30_000,
  });
  await expect(print(page)).toContainText("Cthird");
});

test("a revision is not taken for the one now in its place", async ({
  page,
}) => {
  const release = await sheetWith(page, ["first", "second"]);
  await page.getByTestId("revision-remove").first().click();
  await expect(rows(page)).toHaveCount(1);
  await add(page, "third", 2);
  await cell(page, "revision:1:description").click();
  await editor(page).fill(TEXT);
  await editor(page).press("Enter");
  await expect(rows(page)).toContainText([TEXT, "third"]);
  release();
  await expect(print(page)).toContainText(`B${TEXT}`, { timeout: 30_000 });
  await expect(print(page)).toContainText("Cthird");
});

test("Ctrl+Z twice undoes twice, however slow the first is", async ({
  page,
}) => {
  await sheetWith(page, ["first", "second"]);
  let go = () => undefined as void;
  const held = new Promise<void>((resolve) => (go = resolve));
  await page.route("**/undo*", async (route) => {
    await held;
    await route.continue();
  });
  const asked = page.waitForRequest("**/undo*");
  await page.keyboard.press("Control+z");
  await asked;
  await page.keyboard.press("Control+z");
  go();
  await expect(rows(page)).toHaveCount(0);
});

test("text for a revision that was undone is handed back", async ({ page }) => {
  const release = await sheetWith(page, ["first", "second"]);
  await page.getByTestId("undo-button").click();
  await expect(rows(page)).toHaveCount(1);
  await cell(page, "revision:1:description").click();
  await editor(page).fill(TEXT);
  release();
  await expect(page.getByTestId("sheet-cell-gone")).toBeVisible({
    timeout: 30_000,
  });
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveValue(TEXT);
  await editor(page).press("Enter");
  const back = page.getByTestId("drawing-unsaved-text");
  await expect(back).toContainText("no longer in the table");
  await expect(back).toContainText(TEXT);
  await expect(rows(page)).toHaveText([/first/]);
});
