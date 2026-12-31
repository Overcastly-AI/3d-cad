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

test("Escape in the cell brings the size back", async ({ page }) => {
  const { id, field, open } = mountOf("extrude-depth");
  await open(page);
  await type(page, id, "7");
  await expect(page.getByTestId(field)).toHaveValue("7");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId(field)).toHaveValue("30");
  await expect(page.getByTestId("extrude-editor")).toBeVisible();
});

/**
 * Keys pressed with no frame drawn between them. `6 Tab 25` on a hole used to
 * make it 625 across, and leave its depth alone.
 */
async function burst(page: Page, keys: string[]) {
  await page.evaluate((all) => {
    for (const key of all)
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
  }, keys);
}

test("a hole's two sizes typed in one burst each land in their own", async ({
  page,
}) => {
  const { id, field, open } = mountOf("hole-diameter-gauge");
  const depth = page.getByTestId("hole-blind-depth");
  await open(page);
  await expect(depth).toHaveValue("12");
  await page.getByTestId(`${id}-handle`).focus();
  await burst(page, ["6", "Tab", "2", "5"]);
  await expect(page.getByTestId(field)).toHaveValue("6");
  await expect(depth).toHaveValue("25");
  await expect(cell(page, id)).toBeFocused();
  await expect(cell(page, id)).toHaveValue("25");
  // Escape gives the depth its own number back, and the command stays.
  await page.keyboard.press("Escape");
  await expect(depth).toHaveValue("12");
  await expect(page.getByTestId(field)).toHaveValue("6");
  await expect(page.getByTestId("hole-editor")).toBeVisible();
});
