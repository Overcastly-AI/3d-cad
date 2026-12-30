import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "./fixtures";
import {
  clickExport,
  closeMenu,
  expectExportNotice,
  exportButton,
  exportRow,
} from "./header";

import { createFeature, SQUARE_20 } from "./partSeed";
import { createPartViaApi, seedSession } from "./support";

/**
 * CAN THE USER GET A FILE OUT? — the reachability of export, driven against the
 * real stack (EXPORT-1; founder, 2026-08-17: *"the button to export should not
 * be with all the mass properties."*).
 *
 * The defect this spec fences off was not a missing capability. Export worked;
 * it was parented to the Inspector's readout stack, so collapsing that panel —
 * a gesture design mandate 3 actively invites, since the viewport is the hero —
 * removed the only way to issue a file. Measured before the fix, at 1600x1000:
 * with the Inspector collapsed via its own `panel-collapse-inspector` control,
 * `[data-testid="part-export-controls"]` was count 0 / visible false, and the
 * export cell was **53 Tab presses** from the start of the document.
 *
 * So the assertions here are about PLACE, not about STEP: Export is at the top
 * right of every document, whatever the panels do, and the file is real.
 */

/** Sketch + extrude a 20 mm cube through the real gateway. */
async function seedCubePart(page: Page): Promise<string> {
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, "Motor mount plate");
  const sketch = await createFeature(page, account.token, part.id, {
    name: "Sketch1",
    feature: { type: "sketch", version: 1, params: SQUARE_20 },
    expected_tree_version: 0,
  });
  await createFeature(page, account.token, part.id, {
    name: "Extrude1",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketch.feature.id },
        distance_mm: 20,
        operation: "add",
        direction: "normal",
      },
    },
    expected_tree_version: sketch.tree_version,
  });
  return part.id;
}

test.describe("Export is reachable", () => {
  test("with the Inspector collapsed, and writes a real STEP", async ({
    page,
  }) => {
    const partId = await seedCubePart(page);
    await page.goto(`/parts/${partId}`);
    await expect(page.getByTestId("body-inspector")).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByTestId("part-export-controls")).toHaveAttribute(
      "data-export-state",
      "ready",
    );

    // THE AUDIT'S EXACT PROBE: shut the panel with its own control.
    await page.getByTestId("panel-collapse-inspector").click();
    await expect(exportButton(page)).toBeInViewport();

    const downloadPromise = page.waitForEvent("download");
    await clickExport(page, "step");
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.step$/);
    const content = await readFile(await download.path(), "utf-8");
    expect(content.startsWith("ISO-10303-21")).toBe(true);
    expect(content).toContain("END-ISO-10303-21");
  });

  test("is a short keyboard walk from the start of the document", async ({
    page,
  }) => {
    const partId = await seedCubePart(page);
    await page.goto(`/parts/${partId}`);
    await expect(page.getByTestId("body-inspector")).toBeVisible({
      timeout: 30_000,
    });
    // Home, the register, the name, the unit, Render, Export. It was 53 presses
    // from the right panel, then 11 from the end of the ribbon.
    await page.getByTestId("home-link").focus();
    for (let i = 0; i < 5; i += 1) await page.keyboard.press("Tab");
    await expect(exportButton(page)).toBeFocused();
  });

  test("says why there is no file when there is no body", async ({ page }) => {
    const account = await seedSession(page);
    const part = await createPartViaApi(page, account.token, "Sketch only");
    await createFeature(page, account.token, part.id, {
      name: "Sketch1",
      feature: { type: "sketch", version: 1, params: SQUARE_20 },
      expected_tree_version: 0,
    });

    await page.goto(`/parts/${part.id}`);
    await expect(page.getByTestId("part-export-controls")).toHaveAttribute(
      "data-export-state",
      "no-body",
      { timeout: 30_000 },
    );
    // The button still opens, so the reason is read; the rows do nothing.
    await expect(exportButton(page)).toBeEnabled();
    await expect(exportButton(page)).toHaveAccessibleDescription("No body");
    await expectExportNotice(page, "No body");
    await expect(await exportRow(page, "step")).toBeDisabled();
  });

  test("assembly: export without first choosing an inspector tab", async ({
    page,
  }) => {
    const partId = await seedCubePart(page);

    await page.goto("/assemblies");
    await page.getByTestId("create-assembly-name").fill("Bolted plates");
    await page.getByTestId("create-assembly-name").press("Enter");
    const row = page
      .getByTestId("assembly-row")
      .filter({ hasText: "Bolted plates" });
    await expect(row).toBeVisible();
    await row.getByTestId("assembly-open").click();
    await expect(page).toHaveURL(/\/assemblies\/[0-9a-f-]+$/);

    // Before any instance exists Export is there, inert, and says why.
    await expect(await exportRow(page, "step")).toBeDisabled();
    await closeMenu(page);

    await page.getByTestId("add-instance").click();
    await page.getByTestId(`add-instance-part-${partId}`).click();
    await expect(page.getByTestId("instance-row")).toHaveCount(1, {
      timeout: 30_000,
    });
    await page.getByTestId("add-instance-done").click();

    // No Solve / Parts / Clash tab was ever touched.
    const downloadPromise = page.waitForEvent("download");
    await clickExport(page, "step");
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("bolted-plates.step");
    const content = await readFile(await download.path(), "utf-8");
    expect(content.startsWith("ISO-10303-21")).toBe(true);
  });
});
