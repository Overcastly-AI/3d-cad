import { expect, type Locator, type Page } from "./fixtures";

/**
 * Start a part tool the way a person does: press it on the bar, or, when the
 * bar has no room for it at this width, open its group's menu and press it
 * there. `by` is the hand doing it.
 */
export async function pressTool(
  page: Page,
  testId: string,
  by: "mouse" | "finger" = "mouse",
): Promise<void> {
  const press = (target: Locator) =>
    by === "finger" ? target.tap() : target.click();
  const tool = page.getByTestId(testId);
  // Ready (`aria-disabled`), wherever it is.
  await expect(tool).toBeEnabled({ timeout: 60_000 });
  if (await tool.isVisible()) {
    await press(tool);
    return;
  }
  const group = page.getByRole("group").filter({ has: tool });
  const name = (await tool.getAttribute("aria-label"))?.split(" — ")[0];
  await press(group.locator('button[aria-haspopup="menu"]'));
  await press(
    group.getByRole("menuitem", { name: new RegExp(`^${name ?? testId}\\b`) }),
  );
}
