import { readFile } from "node:fs/promises";

import { section } from "@loft/design/tokens";

import { expect, type Page, test } from "./fixtures";
import {
  buildBracket,
  PartWriter,
  seedBracketOnBoard,
  seedMirroredArms,
} from "./materialParts";
import { waitForSolved } from "./assemblyFlow";
import { toggleSuppressed } from "./partBrowser";
import { createPartViaApi, SCREENSHOT_DIR, seedSession } from "./support";

/**
 * Render, through the real stack: the view on screen becomes a picture that can
 * be stopped, taken up again and saved, and the part knows nothing of it. This
 * machine draws in software, so the pictures here are small drafts.
 */
const SHOTS = `${SCREENSHOT_DIR}/render-picture`;

test.use({ viewport: { width: 900, height: 600 } });
test.setTimeout(900_000);

const stage = (page: Page) => page.getByTestId("render-stage");

async function openSteelBracket(page: Page): Promise<{
  id: string;
  version: () => Promise<number>;
}> {
  const { token } = await seedSession(page);
  const { id } = await createPartViaApi(page, token, "Steel bracket");
  const part = new PartWriter(page, token, id);
  await buildBracket(part);
  await part.dress({
    materials: { default_material: "steel_1018", bodies: [] },
  });
  await page.goto(`/parts/${id}`);
  await ready(page);
  return {
    id,
    version: async () => {
      const got = await page.request.get(`/api/v1/parts/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return ((await got.json()) as { tree_version: number }).tree_version;
    },
  };
}

async function ready(page: Page): Promise<void> {
  await expect(page.getByTestId("view-render")).toBeVisible({
    timeout: 90_000,
  });
  await page
    .getByRole("button", { name: /got it/i })
    .click({ timeout: 15_000 })
    .catch(() => undefined);
}

const passes = async (page: Page) =>
  Number(await stage(page).getAttribute("data-samples"));

type Spot = [x: number, y: number];

/** Where the viewport shows *hex*. */
const spotsOf = (page: Page, hex: string): Promise<Spot[]> =>
  page.evaluate((color) => {
    const from = document.querySelector<HTMLCanvasElement>(
      '[data-testid="viewport"] canvas',
    )!;
    const canvas = document.createElement("canvas");
    canvas.width = from.width;
    canvas.height = from.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(from, 0, 0);
    const px = context.getImageData(0, 0, from.width, from.height).data;
    const want = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
    const out: [number, number][] = [];
    for (let i = 0; i < px.length; i += 4) {
      if (want.every((value, c) => Math.abs(value - px[i + c]!) <= 6)) {
        out.push([(i / 4) % from.width, Math.floor(i / 4 / from.width)]);
      }
    }
    return out;
  }, hex);

const WARM = 50;
/** Where the viewport shows wood. */
const woodSpots = (page: Page): Promise<Spot[]> =>
  page.evaluate((warm) => {
    const from = document.querySelector<HTMLCanvasElement>(
      '[data-testid="viewport"] canvas',
    )!;
    const canvas = document.createElement("canvas");
    canvas.width = from.width;
    canvas.height = from.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(from, 0, 0);
    const px = context.getImageData(0, 0, from.width, from.height).data;
    const out: [number, number][] = [];
    for (let i = 0; i < px.length; i += 4) {
      if (px[i]! - px[i + 2]! > warm) {
        out.push([(i / 4) % from.width, Math.floor(i / 4 / from.width)]);
      }
    }
    return out;
  }, WARM);

/** The saved file: its size, how many colors it has, how much of it is
 * see-through, its pixels in the colors of wood, and the share of *spots*
 * that are nearly *hex*, and that are wood. */
async function savePicture(page: Page, spots: Spot[] = [], hex = "#000000") {
  const download = page.waitForEvent("download");
  await page.getByTestId("render-save").click();
  const file = await download;
  const png = (await readFile(await file.path())).toString("base64");
  const read = await page.evaluate(
    async ({ png, spots, hex, warmth }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const { width, height } = image;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      const px = context.getImageData(0, 0, width, height).data;
      const colors = new Set<number>();
      let [clear, warm] = [0, 0];
      for (let i = 0; i < px.length; i += 4) {
        colors.add((px[i]! << 16) | (px[i + 1]! << 8) | px[i + 2]!);
        if (px[i + 3] === 0) clear += 1;
        if (px[i]! - px[i + 2]! > warmth) warm += 1;
      }
      const want = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
      const same = spots.filter(([x, y]) =>
        want.every(
          (value, c) => Math.abs(value - px[(y * width + x) * 4 + c]!) <= 12,
        ),
      ).length;
      return {
        width,
        height,
        colors: colors.size,
        clear: clear / (px.length / 4),
        warm,
        share: same / Math.max(spots.length, 1),
        woodShare:
          spots.filter(([x, y]) => {
            const i = (y * width + x) * 4;
            return px[i]! - px[i + 2]! > warmth;
          }).length / Math.max(spots.length, 1),
        corner: [...px.slice(0, 4)],
      };
    },
    { png, spots, hex, warmth: WARM },
  );
  return { name: file.suggestedFilename(), ...read };
}

test("a view is rendered, stopped, taken up again and saved", async ({
  page,
}) => {
  const part = await openSteelBracket(page);
  const before = await part.version();
  const canvas = await page
    .getByTestId("viewport")
    .locator("canvas")
    .first()
    .evaluate((one: HTMLCanvasElement) => [one.width, one.height]);

  await page.getByTestId("view-render").click();
  await expect(stage(page)).toHaveAttribute("data-phase", "rendering", {
    timeout: 300_000,
  });
  await expect
    .poll(() => passes(page), { timeout: 300_000 })
    .toBeGreaterThan(1);

  // Stop works at once, and nothing is worked out after it.
  await page.keyboard.press("Escape");
  await expect(stage(page)).toHaveAttribute("data-phase", "stopped", {
    timeout: 2_000,
  });
  const at = await passes(page);
  await page.waitForTimeout(3_000);
  expect(await passes(page)).toBe(at);

  const studio = await savePicture(page);
  expect(studio.name).toBe("Steel bracket.png");
  expect([studio.width, studio.height]).toEqual(canvas);
  expect(studio.colors).toBeGreaterThan(200);
  expect(studio.clear).toBe(0);

  // Another background is laid in without starting over.
  await page.getByTestId("render-background").selectOption("white");
  expect((await savePicture(page)).corner).toEqual([255, 255, 255, 255]);
  await page.getByTestId("render-background").selectOption("transparent");
  const cut = await savePicture(page);
  expect(cut.clear).toBeGreaterThan(0.2);
  expect(cut.clear).toBeLessThan(0.98);
  expect(await passes(page)).toBe(at);

  await page.getByTestId("render-continue").click();
  await expect
    .poll(() => passes(page), { timeout: 120_000 })
    .toBeGreaterThan(at);

  // A shortcut does not reach the model behind the picture.
  await page.keyboard.press("e");
  await expect(page.getByTestId("extrude-editor")).toHaveCount(0);

  await page.getByTestId("render-close").click();
  await expect(stage(page)).toHaveCount(0);
  await expect(page.locator("[data-display-style]").first()).toHaveAttribute(
    "data-display-style",
    "shaded",
  );
  expect(await part.version()).toBe(before);
});

test("a lost graphics card is explained, and the model stays", async ({
  page,
}) => {
  await openSteelBracket(page);
  await page.getByTestId("view-render").click();
  await expect(stage(page)).toHaveAttribute("data-phase", "rendering", {
    timeout: 300_000,
  });
  await page
    .getByTestId("render-picture")
    .locator("canvas")
    .evaluate((one: HTMLCanvasElement) =>
      one
        .getContext("webgl2")
        ?.getExtension("WEBGL_lose_context")
        ?.loseContext(),
    );
  await expect(page.getByTestId("render-status")).toContainText(
    "Your model is not affected",
  );
  await page.getByTestId("render-close").click();
  await expect(page.getByTestId("view-render")).toBeEnabled();
  await expect(page.getByTestId("viewport-error")).toHaveCount(0);
});

test("a graphics card that can't is said in plain words", async ({ page }) => {
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    const asked = Object.getOwnPropertyDescriptor(proto, "getExtension")!
      .value as (name: string) => unknown;
    proto.getExtension = function (this: WebGL2RenderingContext, name: string) {
      return name === "EXT_float_blend" ? null : asked.call(this, name);
    } as typeof proto.getExtension;
  });
  await openSteelBracket(page);
  await page.getByTestId("view-render").click();
  await expect(stage(page)).toHaveAttribute("data-phase", "failed", {
    timeout: 120_000,
  });
  await expect(page.getByTestId("render-status")).toContainText(
    "graphics card can't make pictures",
  );
  await expect(page.getByTestId("render-save")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(stage(page)).toHaveCount(0);
  await expect(page.getByTestId("view-render")).toBeEnabled();
});

/** Working on it, whatever the graphics card still needs. */
const started = (page: Page) =>
  expect(page.getByTestId("render-status")).toContainText(
    /graphics card ready|Pass \d/,
    { timeout: 60_000 },
  );
const firstPass = (page: Page) =>
  expect
    .poll(() => passes(page), { timeout: 400_000 })
    .toBeGreaterThanOrEqual(1);
const EVALUATE = /\/api\/v1\/parts\/[^/]+\/evaluate/;

test("a picture waits for the model, and says when it has changed", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  await page.goto(`/parts/${await seedBracketOnBoard(page, token)}`);
  await ready(page);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 60_000,
  });
  // The board goes, and the answer to that takes its time.
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(/\/features\/[^/]+\/suppress$/, async (route) => {
    if (route.request().method() === "PATCH") await held;
    await route.continue();
  });
  await toggleSuppressed(page, 8);
  await page.getByTestId("view-render").click();
  await expect(page.getByTestId("render-status")).toHaveText(
    "Waiting for the model to finish rebuilding",
    { timeout: 60_000 },
  );
  answer();
  await firstPass(page);
  await page.getByTestId("render-stop").click();
  expect((await savePicture(page)).warm).toBeLessThan(100);

  // It comes back while its picture is on screen, from the band behind it.
  await page.getByTestId("undo-button").click();
  await expect(page.getByTestId("render-status")).toHaveText(
    "The model has changed since this picture",
    { timeout: 30_000 },
  );
  await expect(page.getByTestId("render-again")).toBeVisible();
  await page.screenshot({
    path: `${SHOTS}/05-model-changed.jpg`,
    type: "jpeg",
    quality: 82,
  });
  expect((await savePicture(page)).warm).toBeLessThan(100);

  // Another size is of the model as it is now, also asked for in mid-rebuild.
  await page.getByTestId("redo-button").click();
  await page.getByTestId("render-size").selectOption("hd");
  await started(page);
  await page.getByTestId("undo-button").click();
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 60_000,
  });
  await page.getByTestId("render-size").selectOption("screen");
  await firstPass(page);
  await expect(page.getByTestId("render-again")).toHaveCount(0);
  expect((await savePicture(page)).warm).toBeGreaterThan(5_000);
});

test("a rebuild that fails is said, and can be tried again", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  await page.goto(`/parts/${await seedBracketOnBoard(page, token)}`);
  await ready(page);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 60_000,
  });
  await page.route(EVALUATE, (route) => route.abort());
  await toggleSuppressed(page, 8);
  await page.getByTestId("view-render").click();
  await expect(page.getByTestId("render-status")).toContainText(
    "The model could not be rebuilt",
    { timeout: 60_000 },
  );
  await page.unroute(EVALUATE);
  await page.getByTestId("render-retry").click();
  await started(page);
});

test("Render that can't be loaded leaves the page as it is", async ({
  page,
}) => {
  await openSteelBracket(page);
  const typed = page.getByPlaceholder("Find in Steel bracket");
  await typed.fill("bore");
  await page.route("**/RenderStage*", (route) => route.abort());
  await page.getByTestId("view-render").click();
  await expect(page.getByTestId("render-load-error")).toContainText(
    "Your work is not affected",
  );
  await page.getByTestId("render-load-retry").click();
  await expect(page.getByTestId("render-load-error")).toBeVisible();
  await page.unroute("**/RenderStage*");
  await page.getByTestId("render-load-retry").click();
  await expect(stage(page)).toBeVisible();
  await expect(typed).toHaveValue("bore");
});

test("a closed picture is given back to the computer", async ({ page }) => {
  await openSteelBracket(page);
  for (const turn of [0, 1]) {
    await page.getByTestId("view-render").click();
    await expect(stage(page)).toHaveAttribute("data-phase", "rendering", {
      timeout: 300_000,
    });
    await page.evaluate((nth) => {
      const canvas = document.querySelector(
        "[data-testid=render-picture] canvas",
      )!;
      Object.assign(window, { [`canvas${nth}`]: new WeakRef(canvas) });
    }, turn);
    await page.getByTestId("render-close").click();
    await expect(stage(page)).toHaveCount(0);
  }
  // The renderer holds its canvas, and all of the model with it. The last one
  // may still be in React's hands.
  await expect
    .poll(
      async () => {
        await page.requestGC();
        return page.evaluate(
          () =>
            (
              window as unknown as { canvas0: WeakRef<object> }
            ).canvas0.deref() === undefined,
        );
      },
      { timeout: 30_000 },
    )
    .toBe(true);
});

test("an opposite-hand part is drawn as the viewport draws it", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "loft.preferences.v1",
      JSON.stringify({ displayStyle: "realistic" }),
    ),
  );
  const { token } = await seedSession(page);
  await page.goto(`/assemblies/${await seedMirroredArms(page, token)}`);
  await waitForSolved(page);
  await ready(page);
  // From above, where an L and its opposite hand cannot be taken for each other.
  await page.getByTestId("view-top").click();
  await page.waitForTimeout(5_000);
  const wood = await woodSpots(page);
  expect(wood.length).toBeGreaterThan(2_000);
  await page.getByTestId("view-render").click();
  // Enough of them for few of its pixels to be still dark.
  await expect
    .poll(() => passes(page), { timeout: 400_000 })
    .toBeGreaterThan(7);
  await page.getByTestId("render-stop").click();
  const picture = await savePicture(page, wood);
  // The viewport draws dark edges on it; the wrong hand would leave an eighth of it bare.
  expect(picture.woodShare).toBeGreaterThan(0.93);
  expect(picture.warm / wood.length).toBeLessThan(1.3);
});

test("a cut face is drawn as the viewport draws it, and a hidden body is not", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "loft.preferences.v1",
      JSON.stringify({ displayStyle: "realistic" }),
    ),
  );
  const { token } = await seedSession(page);
  await page.goto(`/parts/${await seedBracketOnBoard(page, token)}`);
  await ready(page);
  await page.addStyleTag({ content: "[data-testid=nav-cue]{display:none}" });
  /** More passes for a picture that is looked at. */
  const shots = process.env["UPDATE_SCREENSHOTS"] === "1";
  const shoot = async (name: string) => {
    if (!shots) return;
    await page.screenshot({
      path: `${SHOTS}/${name}.jpg`,
      type: "jpeg",
      quality: 82,
    });
  };
  const rendered = async () => {
    await page.getByTestId("view-render").click();
    await page.getByTestId("render-quality").selectOption("draft");
    await expect
      .poll(() => passes(page), { timeout: 800_000 })
      .toBeGreaterThan(shots ? 15 : 1);
    await page.getByTestId("render-stop").click();
  };

  await page.getByTestId("inspect-more").click();
  await page.getByTestId("section-tool").click();
  await page.getByTestId("section-plane-XZ").click();
  // Near enough for the hatch to be lines, not a mixture.
  const box = (await page.getByTestId("viewport").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 20);
  for (let turn = 0; turn < 16; turn += 1) {
    await page.mouse.wheel(0, -240);
    await page.waitForTimeout(150);
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 60);
  await expect
    .poll(async () => (await spotsOf(page, section.capFill)).length, {
      timeout: 30_000,
    })
    .toBeGreaterThan(300);
  // Textures decode off the main thread; the last frame has them.
  await page.waitForTimeout(5_000);
  const fill = await spotsOf(page, section.capFill);
  await shoot("01-section-realistic");
  await rendered();
  await shoot("02-section-rendered");
  const cut = await savePicture(page, fill, section.capFill);
  expect(cut.share).toBeGreaterThan(0.9);
  await page.getByTestId("render-close").click();

  await page.getByTestId("section-close").click();
  await page.getByTestId("body-visibility-1").click();
  await rendered();
  await shoot("03-oak-hidden-rendered");
  const alone = await savePicture(page);
  expect(cut.warm).toBeGreaterThan(5_000);
  expect(alone.warm).toBeLessThan(cut.warm / 50);
  await page.getByTestId("render-close").click();

  if (!shots) return;
  await page.getByTestId("body-visibility-1").click();
  await page.waitForTimeout(3_000);
  await rendered();
  await shoot("04-steel-on-oak-rendered");
});
