import { readFile } from "node:fs/promises";

import { expect, type Page, test } from "./fixtures";
import { pickDocumentAction } from "./header";
import { buildBracket, outlineSketch, PartWriter, rect } from "./materialParts";
import {
  createPartViaApi,
  distinctCanvasColors,
  SCREENSHOT_DIR,
  seedSession,
} from "./support";

/**
 * A material of one's own, through the real stack: the part's mass is the typed
 * density times the volume, a later edit changes no part until it is asked to,
 * and the part opens whole in another account.
 */
const SHOTS = `${SCREENSHOT_DIR}/material-picker`;
const SLOW = { timeout: 40_000 };

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
test.setTimeout(240_000);

async function open(page: Page, id: string): Promise<void> {
  await page.goto(`/parts/${id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 90_000,
  });
  await expect
    .poll(() => distinctCanvasColors(page), { timeout: 30_000 })
    .toBeGreaterThan(24);
  await page
    .getByRole("button", { name: /got it/i })
    .click({ timeout: 5_000 })
    .catch(() => undefined);
}

/** A 40 mm cube: 64 cm³. */
async function cube(page: Page, token: string): Promise<string> {
  const { id } = await createPartViaApi(page, token, "Cube");
  const part = new PartWriter(page, token, id);
  await part.extrude("Cube", outlineSketch(rect(0, 0, 40, 40)), 40);
  return id;
}

async function fill(
  page: Page,
  values: { name?: string; density?: string; source?: string; unit?: string },
): Promise<void> {
  for (const field of ["name", "density", "source"] as const) {
    const value = values[field];
    if (value !== undefined) {
      await page.getByTestId(`material-form-${field}`).fill(value);
    }
  }
  if (values.unit !== undefined) {
    await page.getByTestId("material-form-unit").selectOption(values.unit);
  }
}

const mass = (page: Page) => page.getByTestId("prop-mass");
const mine = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}, `) }).last();

test("your own material weighs as typed, and changes a part only when asked", async ({
  page,
  browser,
}) => {
  const { token } = await seedSession(page);
  const id = await cube(page, token);
  await open(page, id);

  await page.getByTestId("material-pick").click();
  await page.getByTestId("material-new").click();
  await fill(page, {
    name: "Mill plate",
    density: "2.81",
    unit: "g/cm3",
    source: "Certificate 4471",
  });
  await expect(page.getByTestId("material-form-equals")).toHaveText(
    "2,810 kg/m³",
  );
  await page.getByTestId("appearance-look-wood_oak").click();
  await page.getByTestId("material-form-save").click();
  // 64 cm³ x 2.81 g/cm³.
  await expect(mass(page)).toContainText("179.84", SLOW);
  await expect(page.getByTestId("material-pick")).toContainText("Mill plate");
  await expect(page.getByTestId("material-density")).toHaveText("2.81 g/cm³");
  await expect(page.getByTestId("material-source")).toHaveText(
    "Source: Certificate 4471",
  );

  // Editing it changes the account's, and not the part.
  await page.getByTestId("material-edit").click();
  await expect(page.getByTestId("material-form-density")).toHaveValue("2.81");
  await fill(page, { density: "2.90" });
  await page.getByTestId("material-form-save").click();
  const offer = page.getByTestId("material-update");
  await expect(offer).toContainText("2.81 g/cm³ here, 2.90 g/cm³ there", SLOW);
  await expect(offer).toContainText("changes the weight of this part");
  await expect(mass(page)).toContainText("179.84");

  await page.getByTestId("material-update-apply").click();
  await expect(mass(page)).toContainText("185.6", SLOW);
  await expect(offer).toHaveCount(0);
  await page.getByTestId("appearance-close").click();
  await page.getByTestId("undo-button").click();
  await expect(mass(page)).toContainText("179.84", SLOW);
  await expect(offer).toBeVisible();

  // The file, in another account: same name, mass and source, not theirs yet.
  await expect(page.getByTestId("part-export-controls")).toHaveAttribute(
    "data-export-state",
    "ready",
    SLOW,
  );
  const pending = page.waitForEvent("download");
  await pickDocumentAction(page, "part-export-loft");
  const buffer = await readFile(await (await pending).path());
  const context = await browser.newContext();
  const other = await context.newPage();
  await seedSession(other);
  await other.goto("/");
  await expect(other.getByTestId("import-loft-button")).toBeEnabled();
  await other.getByTestId("import-loft-input").setInputFiles({
    name: "cube.loft",
    mimeType: "application/octet-stream",
    buffer,
  });
  await other.waitForURL(/\/parts\/[^/]+$/, SLOW);
  await expect(mass(other)).toContainText("179.84", { timeout: 90_000 });
  await expect(other.getByTestId("material-pick")).toContainText("Mill plate");
  await expect(other.getByTestId("material-update")).toHaveCount(0);
  await other
    .getByRole("button", { name: /got it/i })
    .click({ timeout: 5_000 })
    .catch(() => undefined);
  await other.getByTestId("material-pick").click();
  await expect(
    other.getByRole("heading", { name: "In this part" }),
  ).toBeVisible();
  await expect(other.getByTestId("material-edit")).toHaveCount(0);
  await mine(other, "Mill plate").click({ button: "right" });
  await other.getByRole("menuitem", { name: "Save to my materials" }).click();
  await expect(
    other.getByRole("heading", { name: "Your materials" }),
  ).toBeVisible(SLOW);
  await expect(other.getByTestId("material-edit")).toBeVisible();
  await context.close();
});

test("a new one is saved with the look it starts with, however long its name", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  await open(page, await cube(page, token));
  await page.getByTestId("material-pick").click();
  await page.getByTestId("material-new").click();
  const name = "W".repeat(80);
  await fill(page, { name, density: "2810" });
  await page.getByTestId("material-form-save").click();
  await expect(mass(page)).toContainText("179.84", SLOW);

  // The name stays inside its swatch and inside the card's button.
  for (const one of [mine(page, name), page.getByTestId("material-pick")]) {
    const over = await one.evaluate((button) => {
      const { right } = button.getBoundingClientRect();
      return [...button.querySelectorAll("span")].some((text) => {
        const range = document.createRange();
        range.selectNodeContents(text);
        return range.getBoundingClientRect().right > right + 0.5;
      });
    });
    expect(over).toBe(false);
  }

  // Changed in another window meanwhile: what is typed here stays, and the
  // second Save goes through.
  await page.getByTestId("material-edit").click();
  await fill(page, { density: "2900", source: "Weighed" });
  const headers = { Authorization: `Bearer ${token}` };
  const url = "/api/v1/materials/mine";
  const list = await page.request.get(url, { headers });
  const { materials } = (await list.json()) as {
    materials: { id: string; look: string }[];
  };
  const other = await page.request.put(`${url}/${materials[0]!.id}`, {
    headers,
    data: {
      name,
      density_text: "2700",
      density_unit: "kg/m3",
      look: materials[0]!.look,
      source_text: "",
      expected_version: 1,
    },
  });
  expect(other.ok()).toBe(true);
  await page.getByTestId("material-form-save").click();
  await expect(page.getByRole("alert")).toContainText(
    "its density is now 2700 kg/m³",
    SLOW,
  );
  await expect(page.getByTestId("material-form-density")).toHaveValue("2900");
  await expect(page.getByTestId("material-form-source")).toHaveValue("Weighed");
  await page.getByTestId("material-form-save").click();
  await expect(page.getByTestId("material-update")).toContainText(
    "2810 kg/m³ here, 2900 kg/m³ there",
    SLOW,
  );
});

test("a library material is duplicated to edit, and deleting it leaves the part", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  const id = await cube(page, token);
  await open(page, id);
  await page.getByTestId("material-pick").click();
  await page.getByTestId("picker-search").fill("17-4ph");
  const steel = page.getByRole("button", { name: /17-4/ });
  await expect(steel).toHaveCount(1);
  await steel.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Duplicate to edit" }).click();
  await expect(page.getByTestId("material-form-name")).toHaveValue(
    /17-4.* copy$/,
  );
  await fill(page, { name: "17-4 H900", density: "7.75", unit: "g/cm3" });
  await page.getByTestId("material-form-save").click();
  await expect(mass(page)).toContainText("496", SLOW);

  await mine(page, "17-4 H900").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByTestId("material-undelete")).toBeVisible(SLOW);
  await expect(mass(page)).toContainText("496");
  await expect(mine(page, "17-4 H900")).toBeVisible();
  await page.getByTestId("material-undelete").click();
  await expect(page.getByTestId("material-undelete")).toHaveCount(0, SLOW);
  await expect(page.getByTestId("material-edit")).toBeVisible();
});

test("the picker opens at the chosen material", async ({ page }) => {
  const { token } = await seedSession(page);
  const { id } = await createPartViaApi(page, token, "Oak cube");
  const part = new PartWriter(page, token, id);
  await part.extrude("Cube", outlineSketch(rect(0, 0, 40, 40)), 40);
  await part.dress({
    materials: { default_material: "white_oak", bodies: [] },
  });
  await open(page, id);
  await page.getByTestId("material-pick").click();
  await expect(page.getByTestId("material-option-white_oak")).toBeInViewport(
    SLOW,
  );
  await expect(page.getByTestId("picker-search")).toBeFocused();
});

test.describe("pictures", () => {
  for (const width of [1440, 1280]) {
    test(`your own material at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 800 });
      const { token } = await seedSession(page);
      await page.addInitScript(() =>
        localStorage.setItem(
          "loft.preferences.v1",
          JSON.stringify({ displayStyle: "realistic" }),
        ),
      );
      const { id } = await createPartViaApi(page, token, "Bracket");
      const part = new PartWriter(page, token, id);
      await buildBracket(part);
      await part.dress({
        materials: { default_material: "aluminium_7075", bodies: [] },
      });
      const shoot = async (name: string) => {
        // Textures decode off the main thread; the last frame has them.
        await page.waitForTimeout(6_000);
        await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
      };
      await open(page, id);
      await page.getByTestId("material-pick").click();
      await page.getByTestId("material-duplicate").click();
      await fill(page, {
        name: "7075 plate, lot 4471",
        density: "2.81",
        unit: "g/cm3",
        source: "Mill certificate 4471",
      });
      await shoot("06-form");
      await page.getByTestId("material-form-save").click();
      await expect(page.getByTestId("material-density")).toHaveText(
        "2.81 g/cm³",
        SLOW,
      );
      await shoot("07-your-materials");
      await mine(page, "7075 plate, lot 4471").click({ button: "right" });
      await shoot("08-menu");
      await page.keyboard.press("Escape");
      await page.getByTestId("material-edit").click();
      await fill(page, { density: "2.83" });
      await page.getByTestId("material-form-save").click();
      await expect(page.getByTestId("material-update")).toBeVisible(SLOW);
      await shoot("09-update");
    });
  }
});
