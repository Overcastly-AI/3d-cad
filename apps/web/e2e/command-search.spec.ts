/**
 * THE `/` SEARCH KNOWS EVERY COMMAND (benchmark 2026-12b, gap 14): the names a
 * Fusion or SolidWorks user types run the command, in the part, the sketcher
 * and the assembly. The registry itself is walked by `commands.test.ts`.
 */
import { expect, test, type Page } from "./fixtures";
import { seedCube } from "./partSeed";
import { createPartViaApi, seedSession } from "./support";

test.use({ viewport: { width: 1280, height: 800 } });
test.describe.configure({ timeout: 120_000 });

/** Type a name into the search and run the first row. */
async function run(page: Page, name: string, id: string): Promise<void> {
  await page.keyboard.press("/");
  await expect(page.getByTestId("command-search-input")).toBeFocused();
  await page.keyboard.type(name);
  const first = page.getByTestId("command-search").getByRole("option").first();
  await expect(first).toHaveAttribute("data-testid", `command-${id}`);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("command-search")).toHaveCount(0);
}

test("part and sketch: datum, offset, delete and the other usual names run", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Search the part");
  await seedCube(page, token, part.id);
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 45_000,
  });
  const rows = page.getByTestId("feature-row");
  const seeded = await rows.count();

  await run(page, "datum", "plane");
  await expect(page.getByTestId("datum-editor")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(seeded + 1, { timeout: 30_000 });

  await run(page, "offset plane", "plane");
  await expect(page.getByTestId("datum-editor")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("datum-editor")).toHaveCount(0);

  // Delete says what it needs, then deletes the selected feature.
  await page.keyboard.press("/");
  await page.keyboard.type("delete");
  await expect(page.getByTestId("command-delete-feature")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator('[data-testid^="timeline-chip-"]').last().click();
  await run(page, "delete", "delete-feature");
  await expect(rows).toHaveCount(seeded, { timeout: 30_000 });

  // The sketcher has its own list.
  await run(page, "new sketch", "sketch");
  await page.getByTestId("plane-XY").click();
  await expect(page.getByTestId("sketch-strip")).toBeVisible();
  await run(page, "offset entities", "tool-offset");
  await expect(page.getByTestId("tool-offset")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await run(page, "corner rectangle", "tool-rect");
  await expect(page.getByTestId("tool-rect")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("assembly: insert component, and what needs a selection says so", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  const created = await page.request.post("/api/v1/assemblies", {
    headers: { Authorization: `Bearer ${token}` },
    data: { name: "Search the assembly" },
  });
  const { id } = (await created.json()) as { id: string };
  await page.goto(`/assemblies/${id}`);
  await expect(page.getByTestId("assembly-hint")).toBeVisible();

  await page.keyboard.press("/");
  await page.keyboard.type("remove");
  await expect(page.getByTestId("command-delete-component")).toContainText(
    "select a component first",
  );
  await page.keyboard.press("Escape");
  await run(page, "insert component", "add-part");
  await expect(page.getByTestId("add-instance-panel")).toBeVisible();
  // An open command locks the search, as it locks the band.
  await page.keyboard.press("/");
  await expect(page.getByTestId("command-search")).toHaveCount(0);
});
