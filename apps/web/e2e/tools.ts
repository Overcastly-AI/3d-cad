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

/**
 * A scale for a sketch *height* mm tall above the origin, so all of it is in
 * the open view under the sketch's bar and its readout: whole mm for points
 * on a 5 mm grid.
 */
export async function roomFor(
  page: Page,
  at: (pt: { x: number; y: number }) => { x: number; y: number },
  height: number,
): Promise<(x: number, y: number) => { x: number; y: number }> {
  const bar = (await page.getByTestId("sketch-strip").boundingBox())!;
  const scale = [1, 0.8, 0.6, 0.4, 0.2].find(
    (k) => at({ x: 0, y: height * k }).y > bar.y + bar.height + 48,
  );
  if (scale === undefined) throw new Error("no room above the origin");
  return (x, y) => ({ x: x * scale, y: y * scale });
}
