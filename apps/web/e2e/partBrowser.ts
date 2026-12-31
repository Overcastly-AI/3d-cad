import { expect, type Locator, type Page } from "@playwright/test";

/**
 * The part browser's rows, for specs whose subject is elsewhere.
 *
 * Rows are asked for by BUILD INDEX (0 is the first feature made), never by
 * their place in the DOM: a sketch sits under the one feature that uses it, so
 * the list on screen is not the build order. Every feature has a row in the
 * page; one that is folded away is not visible, and {@link showFeature} opens
 * what holds it, as a person would.
 */
export function featureRow(page: Page, index: number): Locator {
  return page.locator(
    `[data-testid="feature-row"][data-build-index="${index}"]`,
  );
}

/** The newest feature with a row of its own (not the sketch under it). */
export function lastFeatureRow(page: Page): Locator {
  return page.locator('[data-testid="feature-row"]:not([data-under])').last();
}

/** Open whatever *row* is folded into, then hand it back. */
export async function showRow(page: Page, row: Locator): Promise<Locator> {
  await expect(row).toHaveCount(1);
  const under = await row.getAttribute("data-under");
  if (under !== null && !(await row.isVisible())) {
    await page
      .locator(`[data-feature-id="${under}"] [data-testid^="feature-unfold-"]`)
      .click();
    await expect(row).toBeVisible();
  }
  return row;
}

/** Feature *index*'s tree item (the thing that is clicked), on screen. */
export async function showFeature(page: Page, index: number): Promise<Locator> {
  const item = page.getByTestId(`feature-select-${index}`);
  await expect(item).toHaveCount(1);
  await showRow(page, featureRow(page, index));
  return item;
}

/** Suppress or unsuppress a feature from its row's menu. */
export async function toggleSuppressed(
  page: Page,
  index: number,
): Promise<void> {
  await (await showFeature(page, index)).click({ button: "right" });
  await page.getByTestId("tree-ctx-suppress").click();
}

/** Open Origin, Bodies or Features, if it is closed. */
export async function openGroup(
  page: Page,
  group: "origin" | "bodies" | "features",
): Promise<void> {
  const row = page.getByTestId(`browser-group-${group}`);
  await expect(row).toBeVisible();
  if ((await row.getAttribute("aria-expanded")) === "false") {
    await page.getByTestId(`browser-toggle-${group}`).click();
  }
  await expect(row).toHaveAttribute("aria-expanded", "true");
}

/** What a feature's row says about its kind and state, as it is read aloud. */
export async function expectFeatureSays(
  page: Page,
  index: number,
  said: RegExp,
): Promise<void> {
  await expect(page.getByTestId(`feature-select-${index}`)).toHaveAttribute(
    "aria-label",
    said,
  );
}

/** The last feature made, whatever its row is folded into. */
export function newestFeature(page: Page): Locator {
  return page.locator('[data-testid="feature-row"]').last();
}

/** Say from the body's own menu how it is drawn. */
export async function setBodyDrawn(
  page: Page,
  index: number,
  how: "Ghost" | "Solid",
): Promise<void> {
  await page.getByTestId(`body-select-${index}`).click({ button: "right" });
  await page.getByTestId("ctx-more").click();
  const item = page.getByTestId("body-ctx-ghost");
  await expect(item).toHaveText(how);
  await item.click();
  await expect(page.getByTestId("body-context-menu")).toHaveCount(0);
}

/** Roll the timeline to just after feature *index*, from its row's menu. */
export async function rollTo(page: Page, index: number): Promise<void> {
  await (await showFeature(page, index)).click({ button: "right" });
  await page.getByTestId("tree-ctx-roll-back").click();
}
