import { expect, test, type Page } from "./fixtures";
import { showFeature } from "./partBrowser";
import { createFeature, SQUARE_20 } from "./partSeed";
import { seedSession, SCREENSHOT_DIR } from "./support";

/**
 * "Show sizes as": fractions, feet and inches, or significant digits. It is
 * how a size is written, never the size: a rounded one says so, and looking at
 * it and pressing Enter leaves the stored number as it was.
 */

const IN = 25.4;
/** 11 15/32 in and a hair: no 1/16 is it, and no fraction is it exactly. */
const DEPTH = 291.3178251903;
const WIDTH = 100.123456789;

/** A 100.12 x 100.12 mm plate, DEPTH mm deep, in an inch part. */
async function openPlate(page: Page) {
  const { token } = await seedSession(page);
  const headers = { Authorization: `Bearer ${token}` };
  const made = await page.request.post("/api/v1/parts", {
    data: { name: "Header block", length_unit: "in" },
    headers,
  });
  const { id } = (await made.json()) as { id: string };
  const sized = JSON.parse(
    JSON.stringify(SQUARE_20)
      .replaceAll('"value_mm":20', `"value_mm":${WIDTH}`)
      .replaceAll(/"([xy])":20/g, `"$1":${WIDTH}`),
  ) as typeof SQUARE_20;
  const sketch = await createFeature(page, token, id, {
    name: "Sketch1",
    feature: { type: "sketch", version: 1, params: sized },
    expected_tree_version: 0,
  });
  await createFeature(page, token, id, {
    name: "Extrude1",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketch.feature.id },
        operation: "add",
        direction: "normal",
        distance_mm: DEPTH,
      },
    },
    expected_tree_version: sketch.tree_version,
  });
  await page.goto(`/parts/${id}`);
  await expect(page.getByTestId("prop-volume")).toContainText(/\d/, {
    timeout: 60_000,
  });
  const features = async () => {
    const response = await page.request.get(`/api/v1/parts/${id}/features`, {
      headers,
    });
    const body = (await response.json()) as {
      features: {
        feature: {
          params: {
            distance_mm?: number;
            constraints?: { value_mm?: number }[];
          };
        };
      }[];
    };
    return body.features.map(({ feature }) => feature.params);
  };
  return {
    depth: async () => (await features())[1]?.distance_mm,
    widths: async () =>
      (await features())[0]?.constraints?.flatMap((c) => c.value_mm ?? []),
  };
}

async function pick(page: Page, select: string, value: string) {
  const field = page.getByTestId(`document-${select}`);
  await field.selectOption(value);
  await expect(field).toHaveAttribute("aria-busy", "false");
}

async function choose(page: Page, picks: Record<string, string>) {
  await page.getByTestId("document-unit").click();
  for (const [select, value] of Object.entries(picks)) {
    await pick(page, select, value);
  }
}
const close = (page: Page) =>
  page.getByTestId("document-settings-close").click();
const FRACTIONS = { "size-display-select": "fractions" };

test.use({ viewport: { width: 1280, height: 800 } });

test("sizes read in fractions, a rounded one says so, and metric keeps the choice", async ({
  page,
}) => {
  await openPlate(page);
  const size = page.getByTestId("prop-extents");
  await choose(page, FRACTIONS);
  await expect(page.getByTestId("document-size-example")).toContainText(
    `~63 1/2"`,
  );
  await page.screenshot({
    path: `${SCREENSHOT_DIR}/number-format-settings.png`,
  });
  await close(page);
  await expect(size).toContainText(`~3 15/16" × ~3 15/16" × ~11 1/2"`);
  await expect(size.locator("[title]")).toHaveAttribute(
    "title",
    /, 11\.469206 in$/,
  );
  await page.screenshot({ path: `${SCREENSHOT_DIR}/number-format-part.png` });

  await choose(page, {
    "size-display-select": "feet_fractions",
    "fraction-select": "32",
    "unit-select": "mm",
  });
  await expect(page.getByTestId("document-size-display-select")).toHaveValue(
    "decimals",
  );
  await expect(
    page.getByTestId("document-size-display-select").locator("option"),
  ).toHaveCount(2);
  await close(page);
  await expect(size).toContainText("291.3");
  await choose(page, { "unit-select": "in" });
  await expect(page.getByTestId("document-size-display-select")).toHaveValue(
    "feet_fractions",
  );
  await expect(page.getByTestId("document-fraction-select")).toHaveValue("32");

  await pick(page, "size-display-select", "significant");
  await pick(page, "digits-select", "3");
  await close(page);
  await expect(size).toContainText("3.94 × 3.94 × 11.5");
});

test("looking at a rounded size and pressing Enter changes nothing", async ({
  page,
}) => {
  const stored = await openPlate(page);
  await choose(page, FRACTIONS);
  await close(page);

  // The extrude's field opens on the full number, not on what is shown.
  const field = page.getByTestId("extrude-distance");
  await (await showFeature(page, 1)).dblclick();
  await expect(field).toHaveValue(/^11\.4692\d+$/);
  await field.press("Enter");
  await expect(field).toBeHidden();
  expect(await stored.depth()).toBe(DEPTH);

  // The gauge in the view: its tag shows the fraction and opens on the number.
  await (await showFeature(page, 1)).dblclick();
  const tag = page.getByTestId("extrude-depth-readout");
  await expect(tag).toContainText(`~11 1/2"`);
  await page.getByRole("slider", { name: "Extrude depth" }).focus();
  await page.keyboard.press("Tab");
  await expect(tag.getByRole("textbox")).toHaveValue(/^11\.4692\d+$/);
  await page.keyboard.press("Enter");
  await expect(field).toBeHidden();
  expect(await stored.depth()).toBe(DEPTH);

  // A sketch dimension.
  await (await showFeature(page, 0)).dblclick();
  const glyph = page.locator('[data-kind="distance"]').first();
  await expect(glyph).toHaveText(`~3 15/16"`);
  await expect(glyph).toHaveAttribute("title", "3.941868 in");
  await glyph.click();
  const cell = page.getByTestId("dimension-input");
  await expect(cell).toHaveValue(/^3\.94186\d+$/);
  await cell.press("Enter");
  await expect(cell).toBeHidden();
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-save")).toBeHidden();
  expect(await stored.widths()).toEqual([WIDTH, WIDTH]);
});

test("a fraction can be typed in the field and on the gauge", async ({
  page,
}) => {
  const stored = await openPlate(page);
  const field = page.getByTestId("extrude-distance");
  const inches = () =>
    expect.poll(async () => ((await stored.depth()) ?? 0) / IN, {
      timeout: 30_000,
    });

  await (await showFeature(page, 1)).dblclick();
  await field.fill("11-15/32");
  await expect(page.getByTestId("extrude-editor")).toContainText(
    "= 11.46875 in",
  );
  await field.press("Enter");
  await inches().toBeCloseTo(11.46875, 9);

  // With spaces it subtracts.
  await (await showFeature(page, 1)).dblclick();
  await field.fill("11 - 15/32");
  await field.press("Enter");
  await inches().toBeCloseTo(11 - 15 / 32, 9);

  // On the gauge the tag says in, so 2 is two inches.
  await (await showFeature(page, 1)).dblclick();
  await field.fill("6");
  await page.getByRole("slider", { name: "Extrude depth" }).focus();
  await page.keyboard.type("2 3/4");
  await expect(page.getByTestId("extrude-depth-readout")).toContainText(
    "= 2.75 in",
  );
  await page.keyboard.press("Enter");
  await inches().toBeCloseTo(2.75, 9);

  // One digit is a whole entry.
  await (await showFeature(page, 1)).dblclick();
  await page.getByRole("slider", { name: "Extrude depth" }).focus();
  await page.keyboard.press("3");
  await page.keyboard.press("Enter");
  await inches().toBeCloseTo(3, 9);
});

test("a new part starts the way the user's settings say", async ({ page }) => {
  await seedSession(page);
  await page.goto("/settings/units");
  const set = (id: string, value: string) =>
    page.getByTestId(`settings-new-document-${id}`).selectOption(value);
  await set("unit", "in");
  await set("size-display-select", "fractions");
  await set("fraction-select", "64");
  await page.getByTestId("nav-parts").click();
  await page.getByTestId("create-part-name").fill("Sill plate");
  await page.getByTestId("create-part-submit").click();
  await expect(page).toHaveURL(/\/parts\/[0-9a-f-]+$/, { timeout: 30_000 });
  await page.getByTestId("document-unit").click();
  await expect(page.getByTestId("document-size-display-select")).toHaveValue(
    "fractions",
  );
  await expect(page.getByTestId("document-fraction-select")).toHaveValue("64");
});
