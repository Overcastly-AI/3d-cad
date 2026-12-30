import { expect, type Page, test } from "./fixtures";
import {
  buildBracket,
  buildPillowBlock,
  outlineSketch,
  PartWriter,
  rect,
  seedMotorMount,
  seedWoodFrame,
} from "./materialParts";
import {
  createPartViaApi,
  distinctCanvasColors,
  SCREENSHOT_DIR,
  seedSession,
} from "./support";

/**
 * The realistic display style, through the real stack: what a body is made of is
 * what it looks like, the switch goes back to the shaded style, and picking,
 * sections and stored looks work on top of it. This machine draws in software,
 * where `auto` stays shaded, so each test asks for realistic by name.
 */
const SHOTS = `${SCREENSHOT_DIR}/realistic-materials`;

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
test.setTimeout(240_000);

/** The software renderer takes seconds a frame on a busy machine. */
const SETTLE = { timeout: 40_000 };

const viewport = (page: Page) => page.locator("[data-display-style]").first();

async function preferRealistic(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (localStorage.getItem("loft.preferences.v1") === null) {
      localStorage.setItem(
        "loft.preferences.v1",
        JSON.stringify({ displayStyle: "realistic" }),
      );
    }
  });
}

/** Mean color of the canvas around the middle, as drawn. */
async function middle(page: Page): Promise<[number, number, number]> {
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
    const sum = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) {
      for (let c = 0; c < 3; c += 1) sum[c] = (sum[c] ?? 0) + (px[i + c] ?? 0);
    }
    return sum.map((v) => v / (px.length / 4)) as [number, number, number];
  }, png.toString("base64"));
}

const warmth = ([r, , b]: [number, number, number]) => r - b;

async function expectDrawn(page: Page): Promise<void> {
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 90_000,
  });
  await expect
    .poll(() => distinctCanvasColors(page), { timeout: 30_000 })
    .toBeGreaterThan(24);
}

async function openPart(page: Page, id: string): Promise<void> {
  await page.goto(`/parts/${id}`);
  await expectDrawn(page);
  await page
    .getByRole("button", { name: /got it/i })
    .click({ timeout: 5_000 })
    .catch(() => undefined);
}

test("a part looks like its material, and the switch turns it off", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  await preferRealistic(page);
  const { id } = await createPartViaApi(page, token, "Wood block");
  const part = new PartWriter(page, token, id);
  await part.extrude("Block", outlineSketch(rect(0, 0, 90, 90)), 60);
  await part.dress({
    materials: { default_material: "spf_lumber", bodies: [] },
  });
  await openPart(page, id);
  await expect(viewport(page)).toHaveAttribute(
    "data-display-style",
    "realistic",
  );
  await expect
    .poll(async () => warmth(await middle(page)), SETTLE)
    .toBeGreaterThan(35);

  await page.getByTestId("view-display-style").click();
  await expect(viewport(page)).toHaveAttribute("data-display-style", "shaded");
  await expect
    .poll(async () => Math.abs(warmth(await middle(page))), SETTLE)
    .toBeLessThan(25);

  // The choice is kept.
  await page.reload();
  await expectDrawn(page);
  await expect(viewport(page)).toHaveAttribute("data-display-style", "shaded");
});

test("without a choice, a software-drawn canvas stays shaded", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  const { id } = await createPartViaApi(page, token, "Auto");
  const part = new PartWriter(page, token, id);
  await part.extrude("Block", outlineSketch(rect(0, 0, 40, 40)), 20);
  await openPart(page, id);
  await expect(viewport(page)).toHaveAttribute("data-display-style", "shaded");
});

test("a chosen look is stored, keeps the mass, and undoes", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  await preferRealistic(page);
  const { id } = await createPartViaApi(page, token, "Anodized plate");
  const part = new PartWriter(page, token, id);
  await part.extrude("Plate", outlineSketch(rect(0, 0, 90, 90)), 60);
  await part.dress({
    materials: { default_material: "aluminium_6061", bodies: [] },
  });
  await openPart(page, id);
  const mass = await page.getByTestId("prop-mass").textContent();

  await page.getByTestId("modify-more").click();
  await page.getByTestId("appearance-tool").click();
  await page.getByTestId("appearance-look-aluminum_anodized").click();
  await expect
    .poll(async () => warmth(await middle(page)), SETTLE)
    .toBeLessThan(-35);
  const stored = async () =>
    (
      (await (
        await page.request.get(`/api/v1/parts/${id}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).json()) as { appearances?: { look?: string }[] }
    ).appearances;
  expect(await stored()).toMatchObject([{ look: "aluminum_anodized" }]);
  await page.getByTestId("appearance-close").click();
  await expect(page.getByTestId("prop-mass")).toHaveText(mass ?? "");

  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect
    .poll(async () => Math.abs(warmth(await middle(page))), SETTLE)
    .toBeLessThan(25);
  expect((await stored()) ?? []).toEqual([]);
});

test("a hovered and a picked body stay plain to see, and grain turns", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  await preferRealistic(page);
  const { id } = await createPartViaApi(page, token, "Oak block");
  const part = new PartWriter(page, token, id);
  await part.extrude("Block", outlineSketch(rect(0, 0, 90, 90)), 60);
  await part.dress({
    materials: { default_material: "white_oak", bodies: [] },
  });
  await openPart(page, id);
  await expect
    .poll(async () => warmth(await middle(page)), SETTLE)
    .toBeGreaterThan(35);
  const plain = await middle(page);
  const apart = (a: number[], b: number[]) =>
    Math.hypot(...a.map((v, i) => v - (b[i] ?? 0)));

  // Picking the body in its list marks the whole of it.
  await page.getByText("Body 1", { exact: true }).first().click();
  await expect
    .poll(async () => apart(await middle(page), plain), { timeout: 30_000 })
    .toBeGreaterThan(25);
  await page.keyboard.press("Escape");

  await page.getByTestId("modify-more").click();
  await page.getByTestId("appearance-tool").click();
  const turn = page.getByTestId("appearance-turn-grain");
  await expect(turn).toHaveAttribute("aria-pressed", "false");
  await turn.click();
  await expect(turn).toHaveAttribute("aria-pressed", "true");
  // The turn alone is stored: the body still has only its material's look.
  // The button answers at once, the save a moment later.
  await expect
    .poll(async () => {
      const got = await page.request.get(`/api/v1/parts/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return ((await got.json()) as { appearances?: unknown[] }).appearances;
    })
    .toMatchObject([{ turned: true, material_look: true }]);
});

test.describe("pictures", () => {
  const shoot = async (page: Page, name: string) => {
    // Textures decode off the main thread; the last frame has them.
    await page.waitForTimeout(6_000);
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
  };

  // The first picture in the README, as a JPEG; its caption has these numbers.
  test("pillow block", async ({ page }) => {
    const { token } = await seedSession(page);
    await preferRealistic(page);
    const { id } = await createPartViaApi(page, token, "Pillow block");
    const part = new PartWriter(page, token, id);
    await buildPillowBlock(part);
    await part.dress({
      materials: { default_material: "aluminium_6061", bodies: [] },
    });
    await openPart(page, id);
    await expect(page.getByTestId("prop-volume")).toContainText("228,596.45");
    await expect(page.getByTestId("prop-mass")).toContainText("617.21");
    await page.mouse.move(5, 5);
    await shoot(page, "pillow-block");
  });

  test("steel bracket, before and after", async ({ page }) => {
    const { token } = await seedSession(page);
    await preferRealistic(page);
    const { id } = await createPartViaApi(page, token, "Steel bracket");
    const part = new PartWriter(page, token, id);
    await buildBracket(part);
    await part.dress({
      materials: { default_material: "steel_1018", bodies: [] },
    });
    await openPart(page, id);
    await shoot(page, "steel-bracket-after");
    await page.getByTestId("view-display-style").click();
    await page.mouse.move(5, 5);
    await shoot(page, "steel-bracket-before");
  });

  test("anodized aluminum", async ({ page }) => {
    const { token } = await seedSession(page);
    await preferRealistic(page);
    const { id } = await createPartViaApi(page, token, "Anodized bracket");
    const part = new PartWriter(page, token, id);
    const body = await buildBracket(part);
    await part.dress({
      materials: { default_material: "aluminium_6061", bodies: [] },
      appearances: [
        {
          base_feature_id: body,
          finish: "custom",
          color: "#2c5fa3",
          look: "aluminum_anodized",
        },
      ],
    });
    await openPart(page, id);
    await shoot(page, "anodized-aluminum");
  });

  test("wood framing", async ({ page }) => {
    const { token } = await seedSession(page);
    await preferRealistic(page);
    const id = await seedWoodFrame(page, token);
    await openPart(page, id);
    await shoot(page, "wood-framing");
  });

  test("clear glass", async ({ page }) => {
    const { token } = await seedSession(page);
    await preferRealistic(page);
    const { id } = await createPartViaApi(page, token, "Glass in a frame");
    const part = new PartWriter(page, token, id);
    const frame = await part.extrude(
      "Frame",
      {
        ...outlineSketch(rect(0, 0, 300, 220), [], "XZ"),
        entities: [
          ...outlineSketch(rect(0, 0, 300, 220)).entities,
          ...outlineSketch(rect(30, 30, 270, 190)).entities.map((e) => ({
            ...e,
            id: `i${e.id}`,
          })),
        ],
      },
      40,
    );
    const pane = await part.extrude(
      "Pane",
      outlineSketch(rect(30, 30, 270, 190), [], "XZ"),
      6,
      { merge: false },
    );
    await part.extrude(
      "Post",
      outlineSketch([
        [120, 30],
        [180, 30],
        [180, 70],
        [120, 70],
      ]),
      110,
      { merge: false },
    );
    await part.dress({
      materials: {
        default_material: "brass_c360",
        bodies: [
          { base_feature_id: frame, material: "white_oak" },
          { base_feature_id: pane, material: "glass" },
        ],
      },
    });
    await openPart(page, id);
    await shoot(page, "clear-glass");
  });

  test("an assembly of several materials", async ({ page }) => {
    const { token } = await seedSession(page);
    await preferRealistic(page);
    const id = await seedMotorMount(page, token);
    await page.goto(`/assemblies/${id}`);
    await expect(viewport(page)).toBeVisible({ timeout: 60_000 });
    await page
      .getByRole("button", { name: /got it/i })
      .click({ timeout: 30_000 });
    await page.waitForTimeout(8_000);
    await shoot(page, "assembly");
  });
});
