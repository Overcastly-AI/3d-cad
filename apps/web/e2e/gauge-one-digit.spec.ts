import { expect, test, type Page } from "./fixtures";
import { MOUNTS, type GaugeId } from "./gaugeMounts";
import { installSceneProbe } from "./invariants";

/**
 * What a gauge's cell shows is what is saved. One digit used to be shown and
 * not applied: `7` then Enter read 7 and kept the old size.
 */

/** Do *act*, and give back the parameters of the feature it saves. */
async function saved(page: Page, act: () => Promise<void>): Promise<string> {
  const [request] = await Promise.all([
    page.waitForRequest(
      (r) => r.method() === "POST" && /\/parts\/[^/]+\/features$/.test(r.url()),
    ),
    act(),
  ]);
  const body = request.postDataJSON() as { feature: { params: unknown } };
  return JSON.stringify(body.feature.params);
}

function mountOf(id: GaugeId) {
  const mount = MOUNTS.find((one) => one.id === id);
  if (mount === undefined) throw new Error(`no gauge ${id}`);
  return mount;
}

async function type(page: Page, id: GaugeId, text: string) {
  await page.getByTestId(`${id}-handle`).focus();
  await page.keyboard.type(text);
}

const cell = (page: Page, id: GaugeId) =>
  page.getByTestId(`${id}-readout`).getByRole("textbox");
const ok = (page: Page) => page.getByTestId("in-command-ok").click();

// The openers wait for the camera to rest, which the probe reads.
test.beforeEach(({ page }) => installSceneProbe(page));

for (const { id, tag, field, open } of MOUNTS) {
  // A silent instrument has no cell; the one that speaks for it is here too.
  if (tag === "none") continue;
  for (const [name, accept] of [
    ["Enter", (page: Page) => page.keyboard.press("Enter")],
    ["OK", ok],
  ] as const) {
    test(`${id}: one digit and ${name} saves it`, async ({ page }) => {
      await open(page);
      await expect(page.getByTestId(field)).not.toHaveValue("7");
      await type(page, id, "7");
      if (name === "OK") {
        await expect(cell(page, id)).toHaveValue("7");
        await expect(page.getByTestId(field)).toHaveValue("7");
      }
      expect(await saved(page, () => accept(page))).toMatch(/:-?7[,}]/);
    });
  }
}

test("a size that cannot be read is not saved, and says so", async ({
  page,
}) => {
  const { id, field, open } = mountOf("extrude-depth");
  await open(page);
  await type(page, id, "1-10/3");
  await expect(cell(page, id)).toHaveValue("1-10/3");
  await expect(cell(page, id)).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByTestId(field)).toHaveValue("30");
  // Enter does not take it.
  await page.keyboard.press("Enter");
  await expect(cell(page, id)).toHaveValue("1-10/3");
  // OK leaves the cell, which shows the size again, and saves that size.
  expect(await saved(page, () => ok(page))).toContain('"distance_mm":30');
});

test("Escape in the cell brings the size back", async ({ page }) => {
  const { id, field, open } = mountOf("extrude-depth");
  await open(page);
  await type(page, id, "7");
  await expect(page.getByTestId(field)).toHaveValue("7");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId(field)).toHaveValue("30");
  await expect(page.getByTestId("extrude-editor")).toBeVisible();
});

test("an angle takes a fraction", async ({ page }) => {
  const { id, open } = mountOf("revolve-angle");
  await open(page);
  await type(page, id, "22 1/2");
  expect(await saved(page, () => page.keyboard.press("Enter"))).toMatch(
    /:22\.5[,}]/,
  );
});
