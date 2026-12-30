import { componentRow, fromRowMenu } from "./assemblyFlow";
import {
  billed,
  drill,
  get,
  type Graph,
  heights,
  insert,
  pickRim,
  plate,
  previewed,
  resize,
  solved,
  stackParts,
} from "./fastenerFlow";
import { expect, test } from "./fixtures";
import { installSceneProbe } from "./invariants";
import { SCREENSHOT_DIR, seedSession } from "./support";

/**
 * FASTENER-LENGTH-FOLLOW, end to end: the parts change after the fastener is
 * in. A screw that no longer reaches through its nut says so, and Edit puts it
 * right; a countersink made wider seats the next size flush.
 */

test.use({ deviceScaleFactor: process.env.UPDATE_SCREENSHOTS ? 2 : 1 });

const SHOTS = `${SCREENSHOT_DIR}/fastener-stacks`;
const SIZE = { width: 80, height: 50 };

test("says when a screw no longer reaches through its nut", async ({
  page,
}) => {
  test.setTimeout(480_000);
  await installSceneProbe(page);
  const { token } = await seedSession(page);
  const holes = [
    [15, 25],
    [65, 25],
  ];
  const base = await plate(page, token, "Base", {
    ...SIZE,
    holes,
    thickness: 12,
    direction: "reverse",
  });
  const cover = await plate(page, token, "Cover", {
    ...SIZE,
    holes,
    thickness: 8,
  });
  const { assemblyId, ids } = await stackParts(page, token, "Thicker plates", [
    { ref: base, name: "Base <1>", z: 0 },
    { ref: cover, name: "Cover <1>", z: 0 },
  ]);
  const [baseId = "", coverId = ""] = ids;
  await page.goto(`/assemblies/${assemblyId}`);
  await solved(page);
  await page.getByTestId("insert-fastener").click();
  await pickRim(page, coverId, 15, 8, 25);
  await pickRim(page, coverId, 65, 8, 25);
  await page.getByTestId("fastener-head-washer").selectOption("washer");
  await page.getByTestId("fastener-far-stack").selectOption("washer_nut");
  await previewed(page, 8);
  await insert(page, 10);
  const graph = await get<Graph>(
    page,
    token,
    `/api/v1/assemblies/${assemblyId}`,
  );
  const screw = graph.instances[2]?.id ?? "";
  const short = page.locator('[data-testid^="instance-short-"]');

  // 20 + two washers + the nut = 28.4: a 30 reaches.
  await billed(page, { "ISO 4762 M6 x 30": 2 });
  await expect(page.getByTestId("bom-short")).toHaveCount(0);
  await expect(short).toHaveCount(0);

  // 2 mm more plate: 30.4.
  await resize(page, token, cover, "extrude", { distance_mm: 9 });
  await resize(page, token, base, "extrude", { distance_mm: 13 });
  await page.reload();
  await solved(page);
  await expect(short).toHaveCount(2, { timeout: 30_000 });
  await expect(short.first()).toContainText("ends 0.4 mm before the nut");
  await billed(page, { "ISO 4762 M6 x 30": 2 });
  await expect(page.getByTestId("bom-short")).toHaveCount(1);
  if (process.env.UPDATE_SCREENSHOTS) {
    await page.screenshot({ path: `${SHOTS}/too-short.png` });
  }

  // The way out it names, with the lower plate hidden: it is still clamped,
  // and the nuts stay on it.
  await (await componentRow(page, baseId)).hover();
  await page.getByTestId(`instance-visibility-${baseId}`).click();
  await fromRowMenu(page, screw, "edit-fastener");
  await page.getByTestId("fastener-scope-identical").click();
  await page.getByTestId("fastener-length").selectOption("auto");
  await previewed(page, 8);
  await expect(page.getByTestId("fastener-designation")).toHaveText(
    "2 × ISO 4762 M6 x 35",
  );
  await page.getByTestId("fastener-ok").click();
  await expect(page.getByTestId("fastener-dialog")).toBeHidden({
    timeout: 90_000,
  });
  await solved(page);
  await billed(page, { "ISO 4762 M6 x 35": 2, "ISO 4032 M6": 2 });
  await expect(short).toHaveCount(0);
  await expect(page.getByTestId("bom-short")).toHaveCount(0);
  expect(await heights(page, token, assemblyId)).toMatchObject({
    "ISO 4762 M6 x 35 <1>": [10.6],
    "ISO 4032 M6 <1>": [-14.6],
    "ISO 4032 M6 <2>": [-14.6],
  });
});

test("seats the next size flush in a countersink made wider", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await installSceneProbe(page);
  const { token } = await seedSession(page);
  const part = await plate(page, token, "Plate", {
    ...SIZE,
    holes: [],
    thickness: 12,
  });
  const csk = (width: number) => ({
    type: {
      kind: "countersink",
      csink_diameter_mm: width,
      csink_angle_deg: 90,
    },
  });
  await drill(page, token, part, { x: 40, y: 25, z: 12 }, 4000, [
    { at: [40, 25], diameter: 6.6, params: csk(13.44) },
  ]);
  const { assemblyId, ids } = await stackParts(page, token, "Next size", [
    { ref: part, name: "Plate <1>", z: 0 },
  ]);
  await page.goto(`/assemblies/${assemblyId}`);
  await solved(page);
  await page.getByTestId("insert-fastener").click();
  await pickRim(page, ids[0] ?? "", 40, 12, 25, 6.8);
  await previewed(page, 1);
  await insert(page, 2);
  await resize(page, token, part, "hole", { diameter_mm: 9, ...csk(17.92) });
  await page.reload();
  await solved(page);
  const placed = await get<Graph>(
    page,
    token,
    `/api/v1/assemblies/${assemblyId}`,
  );
  await fromRowMenu(page, placed.instances[1]?.id ?? "", "edit-fastener");
  await page.getByTestId("fastener-size").selectOption("m8");
  await page.getByTestId("fastener-length").selectOption("30");
  await previewed(page, 1);
  await expect(page.getByTestId("fastener-misfit")).toHaveCount(0);
  await page.getByTestId("fastener-ok").click();
  await expect(page.getByTestId("fastener-dialog")).toBeHidden({
    timeout: 90_000,
  });
  await solved(page);
  // The M6 seat it had was 2.24 mm too high for the wider rim.
  expect(await heights(page, token, assemblyId)).toEqual({
    "Plate <1>": [0],
    "ISO 10642 M8 x 30 <1>": [12],
  });
});
