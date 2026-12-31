/**
 * The header, as a user reaches it: the Output drawer at the top right, the
 * document's name, its unit, and the account. Every spec that writes a file
 * goes through `clickExport`.
 */
import { expect, type Locator, type Page } from "@playwright/test";

export type FileFormat =
  "step" | "stl" | "3mf" | "glb" | "svg" | "pdf" | "dxf" | "csv";

/** Open a menu by its button, if it is not open already. */
async function openMenu(page: Page, button: Locator): Promise<Locator> {
  if ((await button.getAttribute("aria-expanded")) !== "true") {
    await button.click();
  }
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

export const outputButton = (page: Page): Locator =>
  page.locator('[data-testid$="export-button"]');

/** Open the Output drawer, if it is not open already. */
export async function openOutput(page: Page): Promise<Locator> {
  const button = outputButton(page);
  if ((await button.getAttribute("aria-expanded")) !== "true") {
    await button.click();
  }
  const drawer = page.getByTestId("output-drawer");
  await expect(drawer).toBeVisible();
  return drawer;
}

/** Close it; the side panel comes back. */
export async function closeOutput(page: Page): Promise<void> {
  await page.getByTestId("output-close").click();
  await expect(page.getByTestId("output-drawer")).toHaveCount(0);
}

/** A format's row in the open drawer. */
export async function exportRow(
  page: Page,
  format: FileFormat,
): Promise<Locator> {
  const drawer = await openOutput(page);
  return drawer.locator(`[data-testid$="export-${format}"]`);
}

export async function closeMenu(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
}

/** Output > the format, once it can be written. Catch the download yourself;
 * the drawer stays open over the side panel. */
export async function clickExport(
  page: Page,
  format: FileFormat,
  timeout = 60_000,
): Promise<void> {
  const row = await exportRow(page, format);
  await expect(row).toBeEnabled({ timeout });
  await row.click();
}

/** The sentence over the formats, read where a user reads it. */
export async function expectExportNotice(
  page: Page,
  text: string | RegExp,
): Promise<void> {
  const drawer = await openOutput(page);
  const notice = drawer.locator('[data-testid$="export-notice"]');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText(text);
  await closeOutput(page);
}

/** A row of the menu on the document's name, by test id. */
export async function pickDocumentAction(
  page: Page,
  testId: string,
): Promise<void> {
  const menu = await openMenu(page, page.getByTestId("document-menu"));
  await menu.getByTestId(testId).click();
}

/** Document settings > Length unit, from the last word of the view bar. */
export async function setUnit(page: Page, unit: string): Promise<void> {
  await page.getByTestId("document-unit").click();
  await page.getByTestId("document-unit-select").selectOption(unit);
  await expect(page.getByTestId("document-unit-value")).toHaveText(unit, {
    timeout: 30_000,
  });
  await page.getByTestId("document-settings-close").click();
  await expect(page.getByTestId("document-settings-dialog")).toHaveCount(0);
}

export async function signOut(page: Page): Promise<void> {
  const menu = await openMenu(page, page.getByTestId("account-button"));
  await menu.getByTestId("sign-out").click();
}
