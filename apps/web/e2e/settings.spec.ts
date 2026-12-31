import { expect, test } from "./fixtures";

import {
  createPartViaApi,
  SCREENSHOT_DIR,
  seedSession,
  seedStoredSession,
} from "./support";

type Page = import("@playwright/test").Page;

/**
 * THE SETTINGS SURFACE (#58) — and the only claim worth testing about a
 * preferences page: does the switch reach the thing it names?
 *
 * A settings row is trivially easy to render and trivially easy to leave
 * unwired, which is the failure this suite is built to catch. So nothing here
 * asserts that a control exists: each case sets a preference on `/settings`,
 * navigates AWAY to the surface that is supposed to honour it, and asserts the
 * effect there — the created part's unit on the register, and the number the
 * orbit rig was handed in the workspace viewport.
 *
 * The scroll-direction case is the one the founder called out: a fixed zoom
 * binding with no invert is a real adoption blocker, and the binding IS the
 * sign of the rig's zoom speed (see `settings/preferences.ts`).
 */
const SHOT_TAG = process.env["SHOT_TAG"] ?? "after";

test.describe("settings — 1440x900", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("is reachable from every register and says whose settings these are", async ({
    page,
  }) => {
    await seedSession(page);
    await page.goto("/");
    await page.getByTestId("nav-settings").click();

    await expect(page.getByTestId("settings-sheet")).toBeVisible();
    await expect(page.getByTestId("settings-scope")).toContainText(
      "saved to your account",
    );
    // ...and the way back is on screen, because this is a place you leave.
    await page.getByTestId("nav-parts").click();
    await expect(page.getByTestId("parts-register")).toBeVisible();
  });

  test("the units preference reaches the parts it creates", async ({
    page,
  }) => {
    await seedSession(page);
    await page.goto("/settings/units");
    await page.getByTestId("settings-new-document-unit").selectOption("in");

    // A new part, filed from the register's own scribe line (filing a part
    // OPENS it, so the assertion lands in the workspace).
    await page.getByTestId("nav-parts").click();
    await page.getByTestId("create-part-name").fill("Inch bracket");
    await page.getByTestId("create-part-submit").click();
    await expect(page).toHaveURL(/\/parts\/[0-9a-f-]+$/, { timeout: 30_000 });

    // The workspace opens in inches — the document was STAMPED, not converted.
    await expect(page.getByTestId("document-unit-value")).toHaveText("in", {
      timeout: 30_000,
    });

    // ...and the register agrees. It says so ONCE, on the header rule, because
    // every part in this drawer is in inches (REGISTER-1: a per-row column
    // repeating one unit spent 8 % of the table width saying nothing). The
    // moment a drawer holds two units the per-row column comes back.
    await page.goto("/");
    await expect(page.getByTestId("part-row")).toHaveCount(1, {
      timeout: 30_000,
    });
    await expect(page.getByTestId("parts-drawer-units")).toHaveText("in");

    // ...and the preference survives a reload, which is what makes it a
    // preference rather than a session accident.
    await page.goto("/settings/units");
    await page.reload();
    await expect(page.getByTestId("settings-new-document-unit")).toHaveValue(
      "in",
    );
  });

  test("inverting the scroll direction reaches the orbit rig", async ({
    page,
  }) => {
    const { token } = await seedSession(page);
    const part = await createPartViaApi(page, token, "Nav bracket");

    await page.goto(`/parts/${part.id}`);
    const viewport = page.getByTestId("viewport");
    await expect(viewport).toBeVisible({ timeout: 30_000 });
    // The shipped binding: one notch of the wheel pulls the camera IN.
    await expect(viewport).toHaveAttribute("data-nav-zoom-speed", "1");

    await page.goto("/settings");
    await page.getByTestId("settings-zoom-inverted").click();
    await page.getByTestId("settings-zoom-sensitivity-fast").click();
    await page.getByTestId("settings-orbit-slow").click();

    await page.goto(`/parts/${part.id}`);
    await expect(viewport).toBeVisible({ timeout: 30_000 });
    // Inverted AND faster: the sign is the direction, the magnitude is the
    // sensitivity, and both reached the camera without a reload.
    await expect(viewport).toHaveAttribute("data-nav-zoom-speed", "-2");
    await expect(viewport).toHaveAttribute("data-nav-rotate-speed", "0.5");
    await expect(viewport).toHaveAttribute("data-nav-pan-speed", "1");
  });

  test("restore defaults puts every preference back", async ({ page }) => {
    await seedSession(page);
    await page.goto("/settings");
    const reset = page.getByTestId("settings-reset");
    await expect(reset).toBeDisabled();

    await page.getByTestId("settings-zoom-inverted").click();
    await page.getByTestId("settings-nav-units").click();
    // Each page restores its own.
    await expect(reset).toBeDisabled();
    await page.getByTestId("settings-new-document-unit").selectOption("ft");
    await reset.click();
    await expect(page.getByTestId("settings-new-document-unit")).toHaveValue(
      "mm",
    );
    await page.getByTestId("settings-nav-preferences").click();
    await expect(reset).toBeEnabled();
    await reset.click();
    await expect(page.getByTestId("settings-zoom-standard")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(reset).toBeDisabled();

    await page.screenshot({
      path: `${SCREENSHOT_DIR}/settings-${SHOT_TAG}-1440.png`,
    });
  });
});

test.describe("settings on the account", () => {
  const LEGACY = "loft.preferences.v1";
  const unit = (page: Page) => page.getByTestId("settings-new-document-unit");

  test("a browser's old settings move once, and an older browser never replaces them", async ({
    page,
    browser,
  }) => {
    const account = await seedSession(page);
    await page.goto("/settings/units");
    await page.evaluate(
      ([key]) =>
        localStorage.setItem(
          key!,
          JSON.stringify({ newDocumentUnit: "in", invertZoom: true }),
        ),
      [LEGACY],
    );
    const moved = page.waitForResponse("**/api/v1/settings/adopt");
    await page.reload();
    expect((await moved).status()).toBe(200);
    await expect(unit(page)).toHaveValue("in");
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), LEGACY))
      .toBeNull();

    // Another computer that Loft was last used on long ago.
    const other = await browser.newContext();
    const there = await other.newPage();
    await seedStoredSession(there, account.token, account.user);
    await there.addInitScript(
      (key) =>
        localStorage.setItem(key, JSON.stringify({ newDocumentUnit: "ft" })),
      LEGACY,
    );
    await there.goto("/settings/units");
    await expect(unit(there)).toHaveValue("in");
    await there.getByTestId("settings-nav-preferences").click();
    await expect(there.getByTestId("settings-zoom-inverted")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await there.getByTestId("settings-nav-units").click();
    await unit(there).selectOption("cm");
    await there.getByTestId("nav-parts").click();
    await other.close();

    await page.reload();
    await expect(unit(page)).toHaveValue("cm");
    await page.getByTestId("settings-nav-preferences").click();
    await expect(page.getByTestId("settings-zoom-inverted")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("a change made while offline is said, kept and saved", async ({
    page,
  }) => {
    await seedSession(page);
    await page.goto("/settings");
    await expect(page.getByTestId("settings-reset")).toBeDisabled();
    await page.route("**/api/v1/settings", (route) => route.abort());
    await page.getByTestId("settings-pan-fast").click();
    await expect(page.getByTestId("settings-error")).toContainText(
      "not on your account yet",
    );
    await page.unroute("**/api/v1/settings");
    const saved = page.waitForResponse(
      (response) => response.request().method() === "PATCH",
    );
    await page.reload();
    expect((await saved).status()).toBe(200);
    await expect(page.getByTestId("settings-error")).toHaveCount(0);
    await expect(page.getByTestId("settings-pan-fast")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("documents open in the projection chosen, and the key card is a click away", async ({
    page,
  }) => {
    const { token } = await seedSession(page);
    const part = await createPartViaApi(page, token, "Square on");
    await page.goto("/settings");
    await page.getByTestId("settings-projection-orthographic").click();
    await page.getByTestId("settings-nav-shortcuts").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto(`/parts/${part.id}`);
    await expect(page.getByTestId("viewport")).toHaveAttribute(
      "data-projection",
      "orthographic",
      { timeout: 30_000 },
    );
  });
});

test.describe("settings — 1366x768", () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test("the sheet fits a small laptop without a root scroll", async ({
    page,
  }) => {
    await seedSession(page);
    await page.goto("/settings");
    await expect(page.getByTestId("settings-sheet")).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      clientHeight: document.documentElement.clientHeight,
    }));
    expect
      .soft(overflow.scrollHeight)
      .toBeLessThanOrEqual(overflow.clientHeight);

    await page.screenshot({
      path: `${SCREENSHOT_DIR}/settings-${SHOT_TAG}-1366.png`,
    });
  });
});
