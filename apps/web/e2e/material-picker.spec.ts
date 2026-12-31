import { expect, type Page, test } from "./fixtures";
import { turnOnAddons } from "./addons";
import {
  buildBracket,
  outlineSketch,
  PartWriter,
  rect,
  seedWoodFrame,
} from "./materialParts";
import { openGroup } from "./partBrowser";
import {
  createPartViaApi,
  distinctCanvasColors,
  SCREENSHOT_DIR,
  seedSession,
} from "./support";

/**
 * The material picker, through the real stack. A look being tried must never be
 * stored, and must be gone after Escape, an undo or a save that fails; a
 * material sets the mass and an appearance does not.
 */
const SHOTS = `${SCREENSHOT_DIR}/material-picker`;

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
test.setTimeout(240_000);

/** The software renderer takes seconds a frame on a busy machine. */
const SETTLE = { timeout: 40_000 };

async function prefer(page: Page, displayStyle: string): Promise<void> {
  await page.addInitScript((style) => {
    localStorage.setItem(
      "loft.preferences.v1",
      JSON.stringify({ displayStyle: style }),
    );
  }, displayStyle);
}

/** How much redder than blue the middle of the canvas is, as drawn. */
async function warmth(page: Page): Promise<number> {
  const box = await page.locator("canvas").first().boundingBox();
  if (box === null) throw new Error("no canvas");
  const png = await page.screenshot({
    clip: {
      x: box.x + box.width * 0.45,
      y: box.y + box.height * 0.45,
      width: 60,
      height: 60,
    },
  });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("no 2d context");
    context.drawImage(image, 0, 0);
    const { data: px } = context.getImageData(0, 0, image.width, image.height);
    let sum = 0;
    for (let i = 0; i < px.length; i += 4)
      sum += (px[i] ?? 0) - (px[i + 2] ?? 0);
    return sum / (px.length / 4);
  }, png.toString("base64"));
}
const WARM = 35;
const expectWarm = (page: Page) =>
  expect.poll(() => warmth(page), SETTLE).toBeGreaterThan(WARM);
const expectGray = (page: Page) =>
  expect
    .poll(async () => Math.abs(await warmth(page)), SETTLE)
    .toBeLessThan(25);

async function openPart(page: Page, id: string): Promise<void> {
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

/** Every write of the part the page makes from here on. */
function watchWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PATCH") writes.push(request.postData() ?? "");
  });
  return writes;
}

const stored = async (page: Page, token: string, id: string) =>
  (await (
    await page.request.get(`/api/v1/parts/${id}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  ).json()) as {
    tree_version: number;
    materials: {
      default_material: string | null;
      bodies: { base_feature_id: string; material: string }[];
    } | null;
    appearances?: { base_feature_id: string; look?: string }[];
    face_appearances?: { look?: string }[];
  };

async function block(page: Page, token: string, name: string) {
  const { id } = await createPartViaApi(page, token, name);
  const part = new PartWriter(page, token, id);
  await part.extrude("Block", outlineSketch(rect(0, 0, 90, 90)), 60);
  return { id, part };
}

test("a material is found by name, tried, put back and applied", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  await prefer(page, "realistic");
  const { id } = await block(page, token, "Oak block");
  await openPart(page, id);
  await expectGray(page);
  const before = await stored(page, token, id);
  const writes = watchWrites(page);

  await page.getByTestId("material-pick").click();
  await expect(page.getByTestId("picker-kind-material")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByTestId("picker-search").fill("oak");
  const oak = page.getByTestId("material-option-white_oak");
  await expect(oak).toContainText("759");
  await expect(page.getByTestId("material-option-steel_1018")).toHaveCount(0);

  // Pointing at it dresses the model and writes nothing.
  await oak.hover();
  await expectWarm(page);
  await expect(page.getByTestId("prop-mass")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expectGray(page);
  await expect(page.getByTestId("appearance-panel")).toBeVisible();
  // So does leaving it.
  await page.getByTestId("picker-search").hover();
  await oak.hover();
  await expectWarm(page);
  await page.getByTestId("picker-search").hover();
  await expectGray(page);
  expect(writes).toEqual([]);
  expect(await stored(page, token, id)).toEqual(before);

  // A click is one write, and the mass follows: 486 cm³ of oak.
  await oak.click();
  await expect(page.getByTestId("prop-mass")).toContainText("368.874", SETTLE);
  await expectWarm(page);
  expect(writes).toHaveLength(1);
  await expect(oak).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("picker-search").fill("");
  await expect(page.getByTestId("material-recent-white_oak")).toBeVisible();
});

test("building products come with the Construction add-on, or stay where used", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  await prefer(page, "shaded");
  const { id, part, ids } = await threeBlocks(page, token);
  await part.dress({
    materials: {
      default_material: null,
      bodies: [{ base_feature_id: ids[1], material: "western_red_cedar" }],
    },
  });
  await openPart(page, id);
  const option = (key: string) => page.getByTestId(`material-option-${key}`);
  const search = page.getByTestId("picker-search");
  const groups = page.getByTestId("picker-grid").getByRole("heading");
  await page.getByTestId("material-pick").click();
  await expect(groups).toHaveText([
    "Aluminum",
    "Carbon and alloy steel",
    "Stainless steel",
    "Tool steel",
    "Cast iron",
    "Copper alloys",
    "Titanium",
    "Zinc and magnesium",
    "Plastics",
    "Rubber",
    "Wood",
    "Glass",
  ]);
  for (const [typed, key] of [
    ["6061", "aluminium_6061"],
    ["Ti64", "titanium_6al_4v"],
    ["acetal", "acetal"],
    ["delrin", "acetal"],
    ["4140", "steel_4140"],
    ["chromoly", "steel_4130"],
  ] as const) {
    await search.fill(typed);
    await expect(option(key)).toBeVisible();
    await expect(option("steel_1018")).toHaveCount(0);
  }

  // Cedar is on a body, so it is here; concrete is not, and says where it is.
  await search.fill("cedar");
  await expect(option("western_red_cedar")).toBeVisible();
  await search.fill("concrete");
  await expect(option("concrete")).toHaveCount(0);
  await expect(page.getByTestId("picker-grid")).toContainText(
    "Turn on Construction",
  );
  // Taken off its body, cedar can still be put back.
  await search.fill("");
  await page.getByTestId("picker-targets").click();
  await page.getByTestId(`appearance-target-${ids[1]}`).click();
  await option("aluminium_7075").click();
  await expect
    .poll(async () => (await stored(page, token, id)).materials?.bodies, SETTLE)
    .toEqual([{ base_feature_id: ids[1], material: "aluminium_7075" }]);
  // 40 mm cube: 64 cm3 at 2.81 g/cm3.
  await expect(page.getByTestId("material-body-mass-2")).toContainText(
    "179.84",
    SETTLE,
  );
  await expect(option("western_red_cedar")).toBeVisible();

  await turnOnAddons(page, token, "construction");
  await openPart(page, id);
  await page.getByTestId("material-pick").click();
  await search.fill("concrete");
  await expect(option("concrete")).toBeVisible();
});

test("a save that fails leaves no look behind", async ({ page }) => {
  const { token } = await seedSession(page);
  await prefer(page, "realistic");
  const { id } = await block(page, token, "Refused");
  await openPart(page, id);
  await page.route(`**/api/v1/parts/${id}`, (route) =>
    route.request().method() === "PATCH" ? route.abort() : route.continue(),
  );
  await page.getByTestId("material-pick").click();
  await page.getByTestId("material-option-white_oak").click();
  await expect(
    page.getByTestId("appearance-panel").getByRole("alert"),
  ).toBeVisible(SETTLE);
  await page.mouse.move(720, 890);
  await expectGray(page);
  expect((await stored(page, token, id)).materials).toMatchObject({
    default_material: null,
    bodies: [],
  });
});

test("an appearance keeps the mass, and gives way to the material's look", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  await prefer(page, "shaded");
  const { id, part } = await block(page, token, "Painted");
  await part.dress({
    materials: { default_material: "steel_1018", bodies: [] },
  });
  await openPart(page, id);
  const mass = await page.getByTestId("prop-mass").textContent();

  // From the right-click menu; the shaded style tries looks on too.
  await page.locator("canvas").first().click({ button: "right" });
  await page.getByTestId("ctx-appearance").click();
  await page.getByTestId("appearance-look-wood_cedar").hover();
  await expectWarm(page);
  await page.keyboard.press("Escape");
  await expectGray(page);
  await page.getByTestId("appearance-look-wood_cedar").click();
  await expect
    .poll(async () => (await stored(page, token, id)).appearances, SETTLE)
    .toMatchObject([{ look: "wood_cedar" }]);
  await expect(page.getByTestId("prop-mass")).toHaveText(mass ?? "", SETTLE);
  await expect(page.getByTestId("appearance-look-wood_cedar")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // An undo with the pointer still on a swatch leaves no look behind.
  const cedar = page.getByTestId("appearance-look-wood_cedar");
  await page.getByTestId("appearance-look-wood_oak").hover();
  await expectWarm(page);
  await page.getByTestId("undo-button").focus();
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await stored(page, token, id)).appearances ?? [], SETTLE)
    .toEqual([]);
  await expectGray(page);
  await expect(page.getByTestId("prop-mass")).toHaveText(mass ?? "", SETTLE);
  await cedar.click();
  await expect(cedar).toHaveAttribute("aria-pressed", "true", SETTLE);

  // A material chosen now sets the mass; the body says it keeps its look.
  await page.getByTestId("picker-kind-material").click();
  await page.getByTestId("material-option-white_oak").click();
  await expect(page.getByTestId("prop-mass")).toContainText("368.874", SETTLE);
  await expect(page.getByTestId("picker-own-look")).toBeVisible();
  await page.getByTestId("picker-use-material-look").click();
  await expect(page.getByTestId("picker-own-look")).toHaveCount(0, SETTLE);
  expect((await stored(page, token, id)).appearances ?? []).toEqual([]);
});

async function threeBlocks(page: Page, token: string) {
  const { id } = await createPartViaApi(page, token, "Three blocks");
  const part = new PartWriter(page, token, id);
  const ids: string[] = [];
  for (const [i, name] of ["Left", "Middle", "Right"].entries()) {
    ids.push(
      await part.extrude(
        name,
        outlineSketch(rect(i * 50, 0, i * 50 + 40, 40)),
        40,
        { merge: false },
      ),
    );
  }
  return { id, part, ids };
}

/** The right-click menu of whatever is in the middle of the canvas. */
async function openMenuAtMiddle(page: Page): Promise<void> {
  const canvas = page.locator("canvas").first();
  const box = await canvas.boundingBox();
  if (box === null) throw new Error("no canvas");
  const at = { x: box.width * 0.5, y: box.height * 0.5 };
  await canvas.hover({ position: at });
  // The item is there once the face under the pointer is known.
  await expect(async () => {
    await page.keyboard.press("Escape");
    await canvas.hover({ position: { x: at.x + 2, y: at.y } });
    await canvas.hover({ position: at });
    await page.waitForTimeout(500);
    await canvas.click({ button: "right", position: at });
    await expect(page.getByTestId("ctx-face-appearance")).toBeVisible({
      timeout: 2_000,
    });
  }).toPass(SETTLE);
}

test("a whole-part material keeps the bodies' own until told otherwise", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  await prefer(page, "realistic");
  const { id, part, ids } = await threeBlocks(page, token);
  const middle = { base_feature_id: ids[1], material: "white_oak" };
  await part.dress({
    materials: { default_material: null, bodies: [middle] },
  });
  await openPart(page, id);
  await expectWarm(page);
  const writes = watchWrites(page);

  // Trying steel on the part leaves the oak body oak, and so does a click.
  await page.getByTestId("material-pick").click();
  const steel = page.getByTestId("material-option-steel_1018");
  await steel.hover();
  await page.waitForTimeout(3_000);
  await expectWarm(page);
  await steel.click();
  await expect(page.getByTestId("prop-mass")).toBeVisible(SETTLE);
  await expectWarm(page);
  expect((await stored(page, token, id)).materials).toEqual({
    default_material: "steel_1018",
    bodies: [middle],
  });
  await expect(page.getByTestId("picker-kept-material")).toHaveText(
    "Body 2 · Middle keeps its own material.",
  );

  // One button takes it too, in one write.
  await page.getByTestId("picker-cover-kept").click();
  await expectGray(page);
  await expect(page.getByTestId("picker-kept-material")).toHaveCount(0, SETTLE);
  expect(writes).toHaveLength(2);
  expect((await stored(page, token, id)).materials).toEqual({
    default_material: "steel_1018",
    bodies: [{ base_feature_id: ids[1], material: "steel_1018" }],
  });
});

test("right-click opens on the body under the pointer, shaded too", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  await prefer(page, "shaded");
  const { id, ids } = await threeBlocks(page, token);
  await openPart(page, id);
  await openMenuAtMiddle(page);
  await page.getByTestId("ctx-material").click();
  await expect(page.getByTestId("picker-targets")).toContainText(
    "Middle",
    SETTLE,
  );
  await page.getByTestId("material-option-white_oak").click();
  await expect
    .poll(async () => (await stored(page, token, id)).materials, SETTLE)
    .toEqual({
      default_material: null,
      bodies: [{ base_feature_id: ids[1], material: "white_oak" }],
    });
});

test("several bodies take a material in one step, by keyboard", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  await prefer(page, "realistic");
  const { id, part, ids } = await threeBlocks(page, token);
  await part.dress({
    materials: { default_material: "steel_1018", bodies: [] },
  });
  await openPart(page, id);
  const writes = watchWrites(page);

  await openGroup(page, "bodies");
  await page.getByTestId("body-select-0").click({ button: "right" });
  await page.getByTestId("body-ctx-material").click();
  await expect(page.getByTestId("picker-targets")).not.toContainText("Whole");
  await page.getByTestId("picker-targets").click();
  await page.getByTestId(`appearance-target-${ids[2]}`).click();
  await expect(page.getByTestId("picker-targets")).toContainText("2 bodies");

  await page.getByTestId("picker-search").fill("wood");
  await page.keyboard.press("ArrowDown");
  const first = page.locator("[data-testid^=material-option-]").first();
  await expect(first).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(first).not.toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("End");
  await page.keyboard.press("Home");
  await expect(first).toBeFocused();
  expect(writes).toEqual([]);
  const key = await first.getAttribute("data-pick");
  await page.keyboard.press("Enter");
  await expect
    .poll(
      async () =>
        (await stored(page, token, id)).materials?.bodies
          .map((body) => [body.base_feature_id, body.material])
          .sort(),
      SETTLE,
    )
    .toEqual([ids[0], ids[2]].map((body) => [body, key]).sort());
  expect(writes).toHaveLength(1);
  // The keyboard stays where it was, and Escape closes the panel.
  await expect(first).toBeFocused();
  await expect(first).not.toHaveAttribute("aria-disabled", "true", SETTLE);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("appearance-panel")).toHaveCount(0);
});

test("a face takes an appearance only", async ({ page }) => {
  const { token } = await seedSession(page);
  await prefer(page, "realistic");
  const { id } = await block(page, token, "One face");
  await openPart(page, id);
  const canvas = page.locator("canvas").first();
  const box = await canvas.boundingBox();
  if (box === null) throw new Error("no canvas");
  const at = { x: box.width * 0.5, y: box.height * 0.5 };
  await canvas.hover({ position: at });
  await page.waitForTimeout(1_500);
  await canvas.click({ button: "right", position: at });
  await page.getByTestId("ctx-face-appearance").click();
  await expect(page.getByTestId("appearance-faces")).toHaveAttribute(
    "data-count",
    "1",
  );
  const cedar = page.getByTestId("appearance-look-wood_cedar");
  await expect(cedar).toBeEnabled(SETTLE);
  await cedar.hover();
  await expectWarm(page);
  await page.keyboard.press("Escape");
  await expectGray(page);
  await cedar.click();
  await expect
    .poll(async () => (await stored(page, token, id)).face_appearances, SETTLE)
    .toMatchObject([{ look: "wood_cedar" }]);
  await page.mouse.move(5, 890);
  await expectWarm(page);
  // A material is for whole bodies: choosing one leaves the faces.
  await page.getByTestId("picker-kind-material").click();
  await expect(page.getByTestId("picker-targets")).toContainText("Whole part");
});

test.describe("pictures", () => {
  const swatchesDrawn = (page: Page) =>
    expect
      .poll(() => page.locator("img[data-swatch]").count(), SETTLE)
      .toBeGreaterThan(20);
  const shoot = async (page: Page, name: string) => {
    // Textures decode off the main thread; the last frame has them.
    await page.waitForTimeout(6_000);
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
  };

  test("the picker on a bracket", async ({ page }) => {
    const { token } = await seedSession(page);
    await prefer(page, "realistic");
    const { id } = await createPartViaApi(page, token, "Bracket");
    const part = new PartWriter(page, token, id);
    await buildBracket(part);
    await part.dress({
      materials: { default_material: "steel_1018", bodies: [] },
    });
    await openPart(page, id);
    await page.getByTestId("material-pick").click();
    await swatchesDrawn(page);
    await page.mouse.move(720, 890);
    await shoot(page, "01-material");
    await page.getByTestId("material-option-brass_c360").hover();
    await shoot(page, "02-trying-brass");
    await page.getByTestId("picker-kind-appearance").click();
    await page.getByTestId("appearance-look-powder_coat").hover();
    await shoot(page, "03-appearance-only");
  });

  test("the picker on a wood frame", async ({ page }) => {
    const { token } = await seedSession(page);
    await turnOnAddons(page, token, "construction");
    await prefer(page, "realistic");
    await openPart(page, await seedWoodFrame(page, token));
    await openGroup(page, "bodies");
    await page.getByTestId("body-select-0").click({ button: "right" });
    await page.getByTestId("body-ctx-material").click();
    await swatchesDrawn(page);
    await page.getByTestId("picker-targets").click();
    await page.getByTestId("picker-search").fill("wood");
    await page.getByTestId("material-option-western_red_cedar").hover();
    await shoot(page, "04-one-body-of-a-frame");
  });

  test("a body's menu in the tree", async ({ page }) => {
    const { token } = await seedSession(page);
    await prefer(page, "realistic");
    const { id, part, ids } = await threeBlocks(page, token);
    await part.dress({
      materials: {
        default_material: "steel_1018",
        bodies: [{ base_feature_id: ids[1], material: "white_oak" }],
      },
    });
    await openPart(page, id);
    await openGroup(page, "bodies");
    await expect(page.getByTestId("body-material-1")).toBeVisible(SETTLE);
    await page.getByTestId("body-select-1").click({ button: "right" });
    await expect(page.getByTestId("body-ctx-material")).toBeVisible();
    await shoot(page, "05-body-row-menu");
  });
});
