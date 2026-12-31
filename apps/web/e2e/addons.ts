import { expect, type Locator, type Page } from "./fixtures";

/** The add-ons the server ships (`packages/loft-plugins` builtin/addons.py). */
export type Addon = "cabinets" | "construction" | "twisted_prism";

/**
 * Turn add-ons on for this account (ADD-ONS: they are off for a new user), so
 * their tools are in the toolbar and the search. Call it before opening the
 * part, with the token `seedSession` returned.
 */
export async function turnOnAddons(
  page: Page,
  token: string,
  ...addons: Addon[]
): Promise<void> {
  for (const addon of addons) {
    const response = await page.request.put(`/api/v1/addons/${addon}`, {
      data: { enabled: true },
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok()) {
      throw new Error(
        `e2e turn on ${addon} failed: ${response.status()} ${await response.text()}`,
      );
    }
  }
}

/**
 * A tool of the Build group, in reach: on the row while its word fits there,
 * and in the group's menu, opened here, when it does not.
 */
export async function buildTool(page: Page, id: string): Promise<Locator> {
  const tool = page.getByTestId(`plugin-tool-${id}`);
  await expect(page.getByTestId("build-tools")).toBeVisible({
    timeout: 30_000,
  });
  if (await tool.isVisible()) return tool;
  await page.getByTestId("build-more").click();
  if (await tool.isVisible()) return tool;
  // Folded, the row's tools are in the menu under the same names.
  const name = (await tool.getAttribute("aria-label"))?.split(" — ")[0] ?? id;
  const row = page.getByRole("menuitem", { name: new RegExp(`^${name}\\b`) });
  await expect(row).toBeVisible();
  return row;
}
