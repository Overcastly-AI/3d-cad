import { readFile } from "node:fs/promises";

import { section } from "@loft/design/tokens";

import { expect, type Page, test } from "./fixtures";
import { openOutput, outputButton } from "./header";
import { buildBracket, PartWriter, seedBracketOnBoard } from "./materialParts";
import { toggleSuppressed } from "./partBrowser";
import { createPartViaApi, seedSession } from "./support";

/**
 * Render, through the real stack: the view on screen becomes a picture that can
 * be stopped, taken up again and saved, and the part knows nothing of it. One
 * picture is really made; without a graphics card that takes a minute or two.
 */

test.use({ viewport: { width: 900, height: 600 } });
test.setTimeout(300_000);

const stage = (page: Page) => page.getByTestId("render-stage");

async function openSteelBracket(page: Page): Promise<void> {
  const { token } = await seedSession(page);
  const { id } = await createPartViaApi(page, token, "Steel bracket");
  const part = new PartWriter(page, token, id);
  await buildBracket(part);
  await part.dress({
    materials: { default_material: "steel_1018", bodies: [] },
  });
  await page.goto(`/parts/${id}`);
  await ready(page);
}

async function treeVersion(
  page: Page,
  token: string,
  id: string,
): Promise<number> {
  const got = await page.request.get(`/api/v1/parts/${id}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return ((await got.json()) as { tree_version: number }).tree_version;
}

async function ready(page: Page): Promise<void> {
  await expect(outputButton(page)).toBeVisible({ timeout: 90_000 });
  await page
    .getByRole("button", { name: /got it/i })
    .click({ timeout: 15_000 })
    .catch(() => undefined);
}

/** Output, and then the picture of the view beside it. */
async function startRender(page: Page): Promise<void> {
  await openOutput(page);
  await page.getByTestId("render-open").click();
}

const passes = async (page: Page) =>
  Number(await stage(page).getAttribute("data-samples"));

const seconds = async (page: Page) =>
  Number(await stage(page).getAttribute("data-seconds"));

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
 * see-through, its pixels in the colors of wood, and of *spots* on a cut face
 * the share in its fill, and the share in its fill, its hatch or a mix of them.
 * Beside a line the two mix, more so with each pass, and how many passes ran is
 * up to the machine. */
async function savePicture(page: Page, spots: Spot[] = []) {
  const download = page.waitForEvent("download");
  await page.getByTestId("render-save").click();
  const file = await download;
  const png = (await readFile(await file.path())).toString("base64");
  const read = await page.evaluate(
    async ({ png, spots, fill, hatch, warmth }) => {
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
      const rgb = (hex: string) =>
        [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
      const [from, to] = [rgb(fill), rgb(hatch)];
      const span = to.map((value, c) => value - from[c]!);
      const length = span.reduce((sum, value) => sum + value * value, 0);
      let [filled, cut] = [0, 0];
      for (const [x, y] of spots) {
        const got = [0, 1, 2].map((c) => px[(y * width + x) * 4 + c]!);
        const along = got.reduce(
          (sum, value, c) => sum + (value - from[c]!) * span[c]!,
          0,
        );
        const mix = Math.min(1, Math.max(0, along / length));
        const near = (part: number) =>
          got.every(
            (value, c) => Math.abs(from[c]! + part * span[c]! - value) <= 12,
          );
        if (near(0)) filled += 1;
        if (near(mix)) cut += 1;
      }
      return {
        width,
        height,
        colors: colors.size,
        clear: clear / (px.length / 4),
        warm,
        filled: filled / Math.max(spots.length, 1),
        cut: cut / Math.max(spots.length, 1),
        corner: [...px.slice(0, 4)],
      };
    },
    {
      png,
      spots,
      fill: section.capFill,
      hatch: section.capHatch,
      warmth: WARM,
    },
  );
  return { name: file.suggestedFilename(), ...read };
}

test("a view is rendered, stopped, taken up again and saved", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "loft.preferences.v1",
      JSON.stringify({ displayStyle: "realistic" }),
    ),
  );
  const { token } = await seedSession(page);
  const id = await seedBracketOnBoard(page, token);
  await page.goto(`/parts/${id}`);
  await ready(page);
  const before = await treeVersion(page, token, id);

  // The wooden body is hidden, and the steel one cut.
  await expect
    .poll(async () => (await woodSpots(page)).length, { timeout: 30_000 })
    .toBeGreaterThan(3_000);
  await page.getByTestId("body-visibility-1").click();
  await expect
    .poll(async () => (await woodSpots(page)).length, { timeout: 30_000 })
    .toBeLessThan(100);
  await page.getByTestId("inspect-more").click();
  await page.getByTestId("section-tool").click();
  await page.getByTestId("section-plane-XZ").click();
  // Near enough for the hatch to be lines, not a mixture.
  const box = (await page.getByTestId("viewport").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let turn = 0; turn < 12; turn += 1) {
    await page.mouse.wheel(0, -240);
    await page.waitForTimeout(150);
  }
  // The drawer narrows the view, and a "Screen" picture is of what is left.
  await openOutput(page);
  await page.mouse.move(box.x + box.width / 4, box.y + box.height - 60);
  await expect
    .poll(async () => (await spotsOf(page, section.capFill)).length, {
      timeout: 30_000,
    })
    .toBeGreaterThan(300);
  // Textures decode off the main thread; the last frame has them.
  await page.waitForTimeout(3_000);
  const fill = await spotsOf(page, section.capFill);
  const canvas = await page
    .getByTestId("viewport")
    .locator("canvas")
    .first()
    .evaluate((one: HTMLCanvasElement) => [one.width, one.height]);

  await startRender(page);
  await expect
    .poll(() => passes(page), { timeout: 400_000 })
    .toBeGreaterThanOrEqual(1);

  // Stop works at once, and nothing is worked out after it.
  await page.keyboard.press("Escape");
  await expect(stage(page)).toHaveAttribute("data-phase", "stopped", {
    timeout: 2_000,
  });
  const at = await passes(page);
  await page.waitForTimeout(2_000);
  expect(await passes(page)).toBe(at);

  const studio = await savePicture(page, fill);
  expect(studio.name).toMatch(/\.png$/);
  expect([studio.width, studio.height]).toEqual(canvas);
  expect(studio.colors).toBeGreaterThan(200);
  expect(studio.clear).toBe(0);
  expect(studio.cut).toBeGreaterThan(0.9);
  expect(studio.filled).toBeGreaterThan(0.6);
  expect(studio.warm).toBeLessThan(100);

  // Another background is laid in without starting over.
  await page.getByTestId("render-background-white").click();
  expect((await savePicture(page)).corner).toEqual([255, 255, 255, 255]);
  await page.getByTestId("render-background-transparent").click();
  const cut = await savePicture(page);
  expect(cut.clear).toBeGreaterThan(0.05);
  expect(cut.clear).toBeLessThan(0.98);
  expect(await passes(page)).toBe(at);

  const spent = await seconds(page);
  await page.getByTestId("render-continue").click();
  await expect
    .poll(() => seconds(page), { timeout: 60_000 })
    .toBeGreaterThan(spent);

  // The panels over the view stepped aside for it.
  await expect(page.getByTestId("feature-tree")).toBeHidden();

  // A shortcut does not reach the model behind the picture.
  await page.keyboard.press("e");
  await expect(page.getByTestId("extrude-editor")).toHaveCount(0);

  await page.getByTestId("render-close").click();
  await expect(stage(page)).toHaveCount(0);
  expect(await treeVersion(page, token, id)).toBe(before);
});

const firstPass = (page: Page) =>
  expect
    .poll(() => passes(page), { timeout: 60_000 })
    .toBeGreaterThanOrEqual(1);

/**
 * The graphics card's program is most of a picture's time here, about a minute
 * for each. These tests are about what is around it, so the browser is given a
 * plain gray in its place, lighter for a larger model; all of Loft's own code
 * still runs.
 */
const flatPictures = (page: Page) =>
  page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    const asked = Object.getOwnPropertyDescriptor(proto, "shaderSource")!
      .value as (shader: WebGLShader, source: string) => void;
    proto.shaderSource = function (shader, source) {
      const picture =
        source.includes("uCutInk") && source.includes("void main");
      asked.call(
        this,
        shader,
        picture
          ? "#version 300 es\nprecision highp float;\nuniform vec4 uFloor;\nout vec4 color;\nvoid main() { color = vec4(vec3(uFloor.w / 1000.0), 1.0); }"
          : source,
      );
      if (picture) Object.assign(window, { flatPicture: true });
    };
  });

/** The stand-in was used: a renamed uniform would bring the minutes back. */
const wasFlat = async (page: Page) =>
  expect(await page.evaluate(() => "flatPicture" in window)).toBe(true);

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
  await startRender(page);
  await expect(stage(page)).toHaveAttribute("data-phase", "failed", {
    timeout: 120_000,
  });
  await expect(page.getByTestId("render-status")).toContainText(
    "graphics card can't make pictures",
  );
  await expect(page.getByTestId("render-save")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(stage(page)).toHaveCount(0);
  await expect(page.getByTestId("render-open")).toHaveAttribute(
    "aria-disabled",
    "false",
  );
});

const EVALUATE = /\/api\/v1\/parts\/[^/]+\/evaluate/;

test("Render that can't be loaded, or loses its card, leaves the page as it is", async ({
  page,
}) => {
  await flatPictures(page);
  await openSteelBracket(page);
  const typed = page.getByPlaceholder("Find in Steel bracket");
  await typed.fill("bore");
  await page.route("**/RenderStage*", (route) => route.abort());
  await startRender(page);
  await expect(page.getByTestId("render-load-error")).toContainText(
    "Your work is not affected",
  );
  await page.getByTestId("render-load-retry").click();
  await expect(page.getByTestId("render-load-error")).toBeVisible();
  await page.unroute("**/RenderStage*");
  await page.getByTestId("render-load-retry").click();
  // The dev server serves its code file by file.
  await expect(stage(page)).toBeVisible({ timeout: 60_000 });
  await expect(typed).toHaveValue("bore");

  // The graphics card goes away in the middle.
  await firstPass(page);
  await wasFlat(page);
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
  await expect(page.getByTestId("render-open")).toHaveAttribute(
    "aria-disabled",
    "false",
  );
  await expect(page.getByTestId("viewport-error")).toHaveCount(0);

  // A closed picture is given back to the computer.
  for (const turn of [0, 1]) {
    await startRender(page);
    await firstPass(page);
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

test("a picture waits for the model, and says when it has changed or failed", async ({
  page,
}) => {
  await flatPictures(page);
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
  await startRender(page);
  await expect(page.getByTestId("render-status")).toHaveText(
    "Waiting for the model to finish rebuilding",
    { timeout: 60_000 },
  );
  answer();
  await firstPass(page);
  await wasFlat(page);
  const alone = (await savePicture(page)).corner[0]!;

  // It comes back while its picture is on screen, from the band behind it.
  await page.getByTestId("undo-button").click();
  await expect(page.getByTestId("render-status")).toHaveText(
    "The model has changed since this picture",
    { timeout: 30_000 },
  );
  await expect(page.getByTestId("render-again")).toBeVisible();
  expect((await savePicture(page)).corner[0]).toBe(alone);

  // Another size is of the model as it is now, also asked for in mid-rebuild.
  await page.getByTestId("redo-button").click();
  await page.getByTestId("render-size-hd").click();
  await expect(page.getByTestId("render-status")).toContainText(
    /graphics card ready|Pass \d/,
    { timeout: 60_000 },
  );
  await page.getByTestId("undo-button").click();
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 60_000,
  });
  await page.getByTestId("render-size-screen").click();
  await firstPass(page);
  await expect(page.getByTestId("render-again")).toHaveCount(0);
  expect((await savePicture(page)).corner[0]).toBeGreaterThan(alone);
  await page.getByTestId("render-close").click();

  // A rebuild that fails is said, and can be tried again.
  await page.route(EVALUATE, (route) => route.abort());
  await toggleSuppressed(page, 8);
  await startRender(page);
  await expect(page.getByTestId("render-status")).toContainText(
    "The model could not be rebuilt",
    { timeout: 60_000 },
  );
  await page.unroute(EVALUATE);
  await page.getByTestId("render-retry").click();
  await firstPass(page);
});
