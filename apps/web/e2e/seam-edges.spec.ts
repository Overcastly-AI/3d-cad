/**
 * SEAMS ARE NOT EDGES (benchmark 2026-12b, item 11). The line where a bore's
 * wall meets itself was offered as an edge: on a plate with seven bores,
 * "Edges parallel to Z" said 11 where the plate has 4. SolidWorks, Fusion 360
 * and Onshape never show it.
 */
import { expect, test } from "./fixtures";
import { seedDenseHolePlate } from "./partSeed";
import {
  createPartViaApi,
  SCREENSHOT_DIR,
  seedSession,
  waitForFrames,
} from "./support";

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

test("a bored plate has 26 edges, 4 of them parallel to Z", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, "Bored plate");
  await seedDenseHolePlate(page, account.token, part.id);
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 120_000,
  });
  await expect(page.getByTestId("prop-faces")).toContainText("13");
  // 12 on the plate and two rims to each bore.
  await expect(page.getByTestId("prop-edges")).toContainText("26");

  await page.getByTestId("new-fillet").click();
  await page.getByTestId("fillet-radius").fill("4");
  await expect(page.locator('[data-testid^="edge-pick-"]')).toHaveCount(26, {
    timeout: 60_000,
  });
  await page.getByTestId("fillet-mode-rule").click();
  await page.getByTestId("fillet-edges").selectOption("axis_z");
  await expect(page.getByTestId("fillet-preview-count")).toContainText(
    "4 edges",
    {
      timeout: 60_000,
    },
  );
  await expect(page.getByTestId("viewport")).toHaveAttribute(
    "data-blend-preview-faces",
    "4",
    { timeout: 60_000 },
  );
  await waitForFrames(page, 6);
  await page.screenshot({
    path: `${SCREENSHOT_DIR}/seam-edges/parallel-to-z-1280.png`,
  });

  await page.getByTestId("fillet-submit").click();
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 60_000,
  });
  await expect(page.getByTestId("prop-faces")).toContainText("17", {
    timeout: 60_000,
  });
});
