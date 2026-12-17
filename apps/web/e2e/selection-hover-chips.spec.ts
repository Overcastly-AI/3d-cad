/**
 * PRE-HIGHLIGHT AND THE SELECTION LIST. Fusion 360 lights what the pointer is
 * over before you click, as the real face or edge, and lists every pick in the
 * dialog where a click on one removes it.
 *
 *  - a face pick (shell here; sketch, datum, hole and draft share the patch)
 *    washes the hovered face's own triangles, not an area-equivalent disc;
 *  - in fillet's edge pick, the dialog lists one chip per picked edge, hovering
 *    a chip lights that edge in the view, and a click on a chip unpicks it.
 */
import { expect, test, type Page } from "./fixtures";

import {
  installSceneProbe,
  namedWorldBox,
  waitForCameraStill,
} from "./invariants";
import { seedCube } from "./partSeed";
import {
  createPartViaApi,
  SCREENSHOT_DIR,
  seedSession,
  waitForFrames,
} from "./support";
import { screenOfOcct } from "./worldScreen";

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

async function openCube(page: Page): Promise<void> {
  await installSceneProbe(page);
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, "Hover cube");
  await seedCube(page, account.token, part.id);
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 90_000,
  });
}

function mark(page: Page, at: string) {
  return page.locator(
    `[data-testid^="edge-pick-"][aria-label*="centred at ${at} millimetres"]`,
  );
}

test("a face pick pre-highlights the real face", async ({ page }) => {
  await openCube(page);
  await page.getByTestId("new-shell").click();
  await expect(page.getByTestId("shell-editor")).toBeVisible();
  await expect(
    page.locator('[data-testid^="shell-face-"]').first(),
  ).toBeVisible({ timeout: 30_000 });
  await waitForCameraStill(page);
  await waitForFrames(page, 4);

  const viewport = page.getByTestId("viewport");
  const top = await screenOfOcct(page, [14, 12, 20]);
  await page.mouse.move(top.x, top.y);
  await expect(viewport).toHaveAttribute("data-shell-face-hover", /\d+/);
  await waitForFrames(page, 4);
  expect(await namedWorldBox(page, "face-patch-trace")).not.toBeNull();
  expect(await namedWorldBox(page, "face-patch-disc")).toBeNull();
  await page.screenshot({ path: `${SCREENSHOT_DIR}/selection-hover-face.png` });

  // Off the body, the highlight goes with the hover.
  await page.mouse.move(5, 5);
  await expect(viewport).not.toHaveAttribute("data-shell-face-hover", /.*/);
  await waitForFrames(page, 4);
  expect(await namedWorldBox(page, "face-patch-trace")).toBeNull();
});

test("fillet lists its picks as chips; hover lights one, a click removes it", async ({
  page,
}) => {
  await openCube(page);
  await page.getByTestId("new-fillet").click();
  await page.getByTestId("fillet-radius").fill("2");
  await page.getByTestId("fillet-mode-pick").click();
  await mark(page, "10, 0, 20").click({ timeout: 30_000 });
  await mark(page, "20, 10, 20").click();
  await expect(page.getByTestId("selected-count")).toHaveText("2 edges picked");

  const chips = page.locator('[data-testid^="fillet-pick-chips-"]');
  await expect(chips).toHaveCount(2);
  await expect(chips.nth(0)).toHaveAccessibleName("Remove Line 20 mm");

  // Hovering the second chip addresses its edge in the view.
  const second = await mark(page, "20, 10, 20").getAttribute("data-testid");
  const secondIndex = (second ?? "").replace("edge-pick-", "");
  await chips.nth(1).hover();
  await expect(page.getByTestId("viewport")).toHaveAttribute(
    "data-edge-pick-hover",
    secondIndex,
  );
  await page.screenshot({ path: `${SCREENSHOT_DIR}/selection-chips.png` });

  // A click on the first chip unpicks that edge only.
  await chips.nth(0).click();
  await expect(page.getByTestId("selected-count")).toHaveText("1 edge picked");
  await expect(chips).toHaveCount(1);
  await expect(mark(page, "10, 0, 20")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(mark(page, "20, 10, 20")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
