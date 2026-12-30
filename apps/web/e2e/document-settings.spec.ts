import { expect, test } from "./fixtures";
import { seedCube } from "./partSeed";
import { createPartViaApi, seedSession, seedStoredSession } from "./support";

/**
 * Document settings: units and decimals, saved with the document. What they
 * change is how values are shown, never the values.
 */

type Page = import("@playwright/test").Page;

const LENGTH = "document-unit-select";
const MASS = "document-mass-unit-select";
const DECIMALS = "document-decimals-select";

async function choose(page: Page, select: string, value: string) {
  await page.getByTestId("document-unit").click();
  await page.getByTestId(select).selectOption(value);
  await expect(page.getByTestId(select)).toHaveAttribute("aria-busy", "false");
  await page.getByTestId("document-settings-close").click();
}

async function openCube(page: Page) {
  const account = await seedSession(page);
  const { id } = await createPartViaApi(page, account.token, "Cover plate");
  await seedCube(page, account.token, id);
  const headers = { Authorization: `Bearer ${account.token}` };
  const tree = (await (
    await page.request.get(`/api/v1/parts/${id}/features`, { headers })
  ).json()) as { tree_version: number };
  const materials = await page.request.patch(`/api/v1/parts/${id}`, {
    headers,
    data: {
      materials: { default_material: "aluminium_6061", bodies: [] },
      expected_tree_version: tree.tree_version,
    },
  });
  expect(materials.status(), await materials.text()).toBe(200);
  await page.goto(`/parts/${id}`);
  await expect(page.getByTestId("prop-mass")).toBeVisible({ timeout: 60_000 });
  return { account, headers, path: `/api/v1/parts/${id}`, url: `/parts/${id}` };
}

test.use({ viewport: { width: 1280, height: 800 } });

test("mass unit and decimals change every readout, and each is one undo step", async ({
  page,
}) => {
  const { headers, path } = await openCube(page);
  const volume = page.getByTestId("prop-volume");
  const size = page.getByTestId("prop-extents");
  const mass = page.getByTestId("prop-mass");
  const before = await size.innerText();
  const features = async () =>
    (
      (await (
        await page.request.get(`${path}/features`, { headers })
      ).json()) as { features: unknown }
    ).features;
  const stored = await features();

  await choose(page, DECIMALS, "3");
  await expect(volume).toContainText(/\d\.\d{3}\b/);
  await expect(size).toContainText(/\d\.\d{3} × \d+\.\d{3} × /);
  await choose(page, MASS, "oz");
  await expect(mass).toContainText(/\d\.\d{3}\s*oz/);
  // Only how they are shown.
  expect(await features()).toEqual(stored);

  await page.reload();
  await expect(mass).toContainText("oz", { timeout: 60_000 });

  await page.getByTestId("undo-button").click();
  await expect(mass).toContainText(/\d\.\d{3}\s*g/);
  await page.getByTestId("undo-button").click();
  await expect(size).toHaveText(before, { useInnerText: true });
  await page.getByTestId("redo-button").click();
  await expect(size).toContainText(/\d\.\d{3} × /);
});

test("a choice made in another window is not replaced unseen", async ({
  page,
  browser,
}) => {
  const { account, headers, path, url } = await openCube(page);
  const other = await browser.newContext();
  const there = await other.newPage();
  await seedStoredSession(there, account.token, account.user);
  await there.goto(url);
  await expect(there.getByTestId("prop-mass")).toBeVisible({ timeout: 60_000 });

  await choose(page, DECIMALS, "4");
  // Its own field, so it is saved beside the other window's.
  await choose(there, LENGTH, "in");
  await there.getByTestId("document-unit").click();
  await expect(there.getByTestId(DECIMALS)).toHaveValue("4");
  // This window has not seen the inches.
  await page.getByTestId("document-unit").click();
  await page.getByTestId(LENGTH).selectOption("cm");
  await expect(
    page.getByTestId("document-settings-dialog").getByRole("alert"),
  ).toContainText("changed in another window");
  await expect(page.getByTestId(LENGTH)).toHaveValue("in");
  expect(
    await (await page.request.get(path, { headers })).json(),
  ).toMatchObject({ length_unit: "in", decimal_places: 4, mass_unit: "auto" });
  await other.close();
});

test("an assembly has them too", async ({ page }) => {
  const { token } = await seedSession(page);
  const made = await page.request.post("/api/v1/assemblies", {
    data: { name: "Frame" },
    headers: { Authorization: `Bearer ${token}` },
  });
  const { id } = (await made.json()) as { id: string };
  await page.goto(`/assemblies/${id}`);
  await choose(page, DECIMALS, "2");
  await choose(page, MASS, "lb");
  await page.reload();
  await page.getByTestId("document-unit").click();
  await expect(page.getByTestId(DECIMALS)).toHaveValue("2");
  await expect(page.getByTestId(MASS)).toHaveValue("lb");
});
