import { expect, test } from "./fixtures";

import { pickDispatch, waitForSolved } from "./assemblyFlow";
import { assemblyViaApi, circles, partViaApi, rectangle } from "./patternFlow";
import { seedSession } from "./support";

/**
 * ASM-TWO-COMMANDS — one command at a time in the assembly workspace: starting
 * one cancels the other, and Enter and Esc act on the open one wherever the
 * mouse left focus.
 */
test("Pattern and Joint never share the workspace; Enter and Esc act on the open one", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const { token } = await seedSession(page);
  const plate = await partViaApi(
    page,
    token,
    "Plate",
    [...rectangle(0, 0, 60, 20), ...circles(3, [{ x: 10, y: 10 }])],
    8,
  );
  const pin = await partViaApi(
    page,
    token,
    "Pin",
    circles(3, [{ x: 0, y: 0 }]),
    12,
  );
  const { id, ids } = await assemblyViaApi(page, token, "Pinned plate", [
    { ref: plate, name: "Plate <1>", at: [0, 0, 0], grounded: true },
    { ref: pin, name: "Pin <1>", at: [0, 0, 40], grounded: false },
  ]);
  const [plateId = "", pinId = ""] = ids;
  await page.goto(`/assemblies/${id}`);
  await waitForSolved(page);
  const pattern = page.getByTestId("pattern-dialog");
  const mateHud = page.getByTestId("mate-hud");
  const joint = page.getByTestId("joint-ok");

  // Esc closes Pattern with focus still on the band's button.
  await page.getByTestId("pattern-components").click();
  await expect(pattern).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pattern).toBeHidden();

  // Joint takes over from Pattern, and Pattern from Joint.
  await page.getByTestId("pattern-components").click();
  await expect(pattern).toBeVisible();
  await page.keyboard.press("j");
  await expect(mateHud).toBeVisible();
  await expect(pattern).toBeHidden();
  await page.getByTestId("pattern-components").click();
  await expect(pattern).toBeVisible();
  await expect(mateHud).toBeHidden();
  // …and Mirror from Pattern.
  await page.getByTestId("mirror-components").click();
  await expect(page.getByTestId("mirror-dialog")).toBeVisible();
  await expect(pattern).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("mirror-dialog")).toBeHidden();

  // Enter right after a Joint's two picks is OK.
  const pickPair = async () => {
    await page.keyboard.press("j");
    await pickDispatch(
      page,
      `[data-testid^="joint-origin-${plateId}-circle-"][aria-label$="at 10, 10, 8 millimeters"]`,
    );
    await pickDispatch(
      page,
      `[data-testid^="joint-origin-${pinId}-circle-"][aria-label$="at 0, 0, 0 millimeters"]`,
    );
    await expect(joint).toBeVisible();
  };
  await pickPair();
  await page.keyboard.press("Enter");
  await expect(joint).toBeHidden({ timeout: 30_000 });
  await expect(page.getByTestId("mate-row")).toHaveCount(1);
  await waitForSolved(page);
  await page.getByTestId("undo-button").click();
  await expect(page.getByTestId("mate-row")).toHaveCount(0);
  await waitForSolved(page);

  // …and so is Enter after an option was clicked.
  await pickPair();
  await page.getByTestId("joint-motion-rigid").click();
  await page.keyboard.press("Enter");
  await expect(joint).toBeHidden({ timeout: 30_000 });
  await expect(page.getByTestId("mate-row")).toHaveCount(1);
  await waitForSolved(page);

  // Pattern: Enter after ticking the seed, then the type, stores one pattern.
  await page.getByTestId("pattern-components").click();
  await page.getByTestId(`pattern-seed-${pinId}`).check();
  await page.getByTestId("pattern-kind-linear").click();
  await page.keyboard.press("Enter");
  await expect(pattern).toBeHidden({ timeout: 30_000 });
  await expect(page.getByTestId("pattern-row")).toHaveCount(1);
});
