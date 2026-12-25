/**
 * WHO OWNS A KEYSTROKE (benchmark 2026-12: top-15 item 10, shaft note 6,
 * enclosure note 6).
 *
 *  · A view key (Shift+digit) turns the VIEW, also while a command is open and
 *    its field has the keyboard: no number changes.
 *  · A digit is always a value. In a focused field it stays there; with focus
 *    on the canvas it goes to the open command's field, and to the on-canvas
 *    value tag only once the user has addressed it (grabbed or focused its
 *    grip).
 *  · A single click on a tree row SELECTS it; it does not open the editor with
 *    a field focused, so the next shortcut letter is not typed into a form.
 *    A double-click edits, as in Fusion.
 */
import { expect, test, type Page } from "./fixtures";
import { createPartViaApi, seedSession } from "./support";

async function sketchAndOpenExtrude(page: Page): Promise<void> {
  await page.getByTestId("new-sketch").click();
  await page.getByTestId("plane-XY").click();
  await expect(page.getByTestId("sketch-step")).toHaveText("On XY");
  await page.keyboard.press("r");
  await page.mouse.click(650, 420);
  await page.mouse.move(980, 640);
  await page.mouse.click(980, 640);
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 30_000,
  });
  await page.getByTestId("new-extrude").click();
  await expect(page.getByTestId("extrude-editor")).toBeVisible();
}

test.use({ viewport: { width: 1280, height: 800 } });

test("a view key goes to the view, a field's digit to the field, and the tag only when addressed", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Key owner");
  await page.goto(`/parts/${part.id}`);
  await sketchAndOpenExtrude(page);
  const viewport = page.getByTestId("viewport");
  const field = page.getByTestId("extrude-distance");
  const tagCell = page
    .getByTestId("extrude-depth-readout")
    .getByRole("textbox");

  // The field is focused on open: its digits are its own, the view stays put.
  await field.fill("");
  await page.keyboard.type("15");
  await expect(field).toHaveValue("15");
  await expect(viewport).not.toHaveAttribute("data-view", "top");

  // Shift+2 is the Top view, from the field too, and the number stands. (`@` is
  // what a US keyboard's Shift+2 types; Playwright's "Shift+2" sends a `2`.)
  await page.keyboard.press("Shift+@");
  await expect(viewport).toHaveAttribute("data-view", "top", {
    timeout: 20_000,
  });
  await expect(field).toHaveValue("15");

  // Focus leaves the form (the canvas has it): a number typed there is the
  // form's, not the view's and not the tag's.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.type("18");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("18");
  await expect(tagCell).toHaveCount(0);
  await expect(viewport).toHaveAttribute("data-view", "top");

  // Address the gauge (its grip has the keyboard): now a digit is the tag's.
  await page.getByRole("slider", { name: "Extrude depth" }).focus();
  await page.keyboard.press("2");
  await page.keyboard.press("5");
  await expect(tagCell).toBeFocused();
  await expect(tagCell).toHaveValue("25");
  await expect(viewport).toHaveAttribute("data-view", "top");
});

test("one click on a tree row selects it; a double-click opens its editor", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Tree click");
  await page.goto(`/parts/${part.id}`);
  await sketchAndOpenExtrude(page);
  await page.getByTestId("extrude-distance").fill("10");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("extrude-editor")).toHaveCount(0, {
    timeout: 30_000,
  });
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 30_000,
  });

  const row = page.getByTestId("feature-select-1");
  await row.click();
  await expect(row).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("extrude-editor")).toHaveCount(0);
  // The next letter is a shortcut, not a character in a form: P opens Pattern.
  await page.keyboard.press("p");
  await expect(page.getByTestId("pattern-editor")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pattern-editor")).toHaveCount(0);

  await row.dblclick();
  await expect(page.getByTestId("extrude-editor")).toBeVisible();
  // The editor takes room from the list, and its feature's row stays in view.
  await expect(row).toBeInViewport({ ratio: 1 });
});

test("/ searches and runs any command, and lists the key card (benchmark item 14)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Command search");
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("viewport")).toBeVisible();

  await page.keyboard.press("/");
  const input = page.getByTestId("command-search-input");
  await expect(input).toBeFocused();
  await page.keyboard.type("top");
  await expect(page.getByTestId("command-view-top")).toContainText("Top view");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("command-search")).toHaveCount(0);
  await expect(page.getByTestId("viewport")).toHaveAttribute(
    "data-view",
    "top",
    { timeout: 20_000 },
  );

  // A verb that needs a body is listed with the reason, and does not run.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("draft");
  await expect(page.getByTestId("command-draft")).toContainText("needs a body");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("draft-editor")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("command-search")).toHaveCount(0);

  // The key card is a command too, and ? still opens it directly.
  await page.keyboard.press("/");
  await page.keyboard.type("shortcuts");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("shortcut-sheet")).toBeVisible();
  await expect(page.getByTestId("shortcut-sheet")).toContainText(
    "Search commands (or Ctrl+K)",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("shortcut-sheet")).toHaveCount(0);
  await page.keyboard.press("?");
  await expect(page.getByTestId("shortcut-sheet")).toBeVisible();
});
