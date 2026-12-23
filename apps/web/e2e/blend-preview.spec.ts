/**
 * THE SHADED FILLET / CHAMFER PREVIEW (benchmark 2026-12, top-15 item 2,
 * "wrong-edge picks produce wrong geometry silently"). While the dialog is
 * open the body is drawn as the server really builds it, as Fusion 360 and
 * SolidWorks do, with the blend's faces tinted by corner; the picks keep
 * resolving against the body before the feature.
 *
 *  - rib roots: eight concave rounds, listed by name, the list scrolling in
 *    the card at 1280 x 800 with OK in reach;
 *  - a radius that cannot be built names the edge, marks it, and leaves the
 *    original body on screen;
 *  - the Preview box is remembered for the session;
 *  - what was previewed is what Create makes.
 */
import { expect, test, type Page } from "./fixtures";

import { section } from "@loft/design/tokens";

import {
  installSceneProbe,
  namedWorldBox,
  waitForCameraStill,
} from "./invariants";
import { seedCube } from "./partSeed";
import { ribRootEdges, seedRibEnclosure } from "./ribEnclosure";
import {
  countTokenPixels,
  createPartViaApi,
  seedSession,
  waitForFrames,
} from "./support";

test.use({ viewport: { width: 1280, height: 800 } });

type Seed = (page: Page, token: string, partId: string) => Promise<unknown>;

async function openPart(page: Page, name: string, seed: Seed): Promise<void> {
  await installSceneProbe(page);
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, name);
  await seed(page, account.token, part.id);
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 120_000,
  });
}

/** Toggle the edge whose mark is centred at `at`, wherever the camera is. */
async function pick(page: Page, at: string): Promise<void> {
  const mark = page.locator(
    `[data-testid^="edge-pick-"][aria-label*="centred at ${at} millimetres"]`,
  );
  await expect(mark).toBeAttached({ timeout: 60_000 });
  await mark.evaluate((node: HTMLElement) => node.click());
}

function shown(page: Page, state = "shown") {
  return expect(page.getByTestId("viewport")).toHaveAttribute(
    "data-blend-preview",
    state,
    { timeout: 60_000 },
  );
}

/** The drawn 3D canvas itself: its image, and how many pixels are orange. */
function canvasLook(page: Page): Promise<{ image: string; orange: number }> {
  return page.evaluate(() => {
    const gl = document.querySelector<HTMLCanvasElement>(
      '[data-testid="viewport"] canvas',
    );
    if (gl === null) throw new Error("no canvas");
    const copy = document.createElement("canvas");
    copy.width = gl.width;
    copy.height = gl.height;
    const ink = copy.getContext("2d");
    if (ink === null) throw new Error("no 2d context");
    ink.drawImage(gl, 0, 0);
    const { data } = ink.getImageData(0, 0, copy.width, copy.height);
    let orange = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
      if (r > 90 && r - b > 60 && g < r * 0.75) orange += 1;
    }
    return { image: copy.toDataURL(), orange };
  });
}

async function notShown(page: Page): Promise<void> {
  await expect(page.getByTestId("viewport")).not.toHaveAttribute(
    "data-blend-preview",
    /.*/,
    { timeout: 60_000 },
  );
}

test("the rib roots preview shaded, and are listed by name in the card", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await openPart(page, "Rib enclosure", seedRibEnclosure);
  await page.getByTestId("new-fillet").click();
  await page.getByTestId("fillet-radius").fill("1.5");
  for (const root of ribRootEdges()) {
    const x = String(Math.round(root.x * 100) / 100);
    await pick(page, `${x}, ${root.y}, ${root.z}`);
  }
  await expect(page.getByTestId("selected-count")).toHaveText("8 edges picked");
  await shown(page);
  const viewport = page.getByTestId("viewport");
  await expect(viewport).toHaveAttribute("data-blend-preview-faces", "8");
  await expect(page.getByTestId("fillet-preview-state")).toHaveText("concave");
  expect(await namedWorldBox(page, "blend-preview-body")).not.toBeNull();

  const rows = page.locator('[data-testid^="fillet-pick-row-"]');
  await expect(rows).toHaveCount(8);
  await expect(rows.first()).toContainText(/^Edge \d+ · 76 mm · concave/);

  // The list scrolls in the card: its last row can be reached, and OK never
  // leaves the screen.
  const list = page.getByTestId("fillet-pick-chips");
  expect(
    await list.evaluate((node) => node.scrollHeight > node.clientHeight),
  ).toBe(true);
  await rows.last().scrollIntoViewIfNeeded();
  await rows.last().hover();
  await expect(viewport).toHaveAttribute("data-edge-pick-hover", /\d+/);
  await expect(page.getByTestId("fillet-submit")).toBeInViewport({ ratio: 1 });

  await rows.last().getByRole("button").click();
  await expect(rows).toHaveCount(7);
  await expect(viewport).toHaveAttribute("data-blend-preview-faces", "7", {
    timeout: 60_000,
  });
});

test("a radius that cannot be built names its edge; Create makes what was shown", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await openPart(page, "Preview cube", seedCube);
  await page.getByTestId("new-fillet").click();
  await page.getByTestId("fillet-radius").fill("2");
  await pick(page, "10, 0, 20");
  await shown(page);
  await expect(page.getByTestId("fillet-preview-state")).toHaveText("convex");

  // The marks are the un-filleted cube's: its 12 edges, whatever is drawn.
  await expect(page.locator('[data-testid^="edge-pick-"]')).toHaveCount(12);

  await page.getByTestId("fillet-radius").fill("30");
  const failure = page.getByTestId("fillet-preview-failure");
  await expect(failure).toHaveText(
    /^The 30 mm radius doesn't fit next to edge \d+\. Try a smaller radius\.$/,
    { timeout: 60_000 },
  );
  await notShown(page);
  await expect(page.getByTestId("viewport")).toHaveAttribute(
    "data-edge-preview-failed",
    "1",
  );
  await expect(page.getByTestId("fillet-pick-row-0")).toHaveAttribute(
    "data-failed",
    "true",
  );

  await page.getByTestId("fillet-radius").fill("3");
  await shown(page);
  await expect(failure).toHaveCount(0);
  // A rebuild slower than the stand-in used to last: what was previewed stays
  // up until the part's own mesh replaces it, never the square body.
  await page.route("**/parts/*/evaluate*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 6_000));
    await route.continue();
  });
  const rebuilt = page.waitForResponse("**/parts/*/evaluate*", {
    timeout: 90_000,
  });
  await page.getByTestId("fillet-submit").click();
  await expect(page.getByTestId("fillet-editor")).toHaveCount(0);
  let done = false;
  void rebuilt.then(() => (done = true));
  while (!done) {
    const state = await page
      .getByTestId("viewport")
      .getAttribute("data-blend-preview");
    if (!done) expect(state).toBe("shown");
    await page.waitForTimeout(250);
  }
  // 20 x 20 x 20 less a (1 - pi/4) * 9 corner along one 20 mm edge.
  await expect(page.getByTestId("prop-volume")).toContainText("7,961", {
    timeout: 60_000,
  });
  await notShown(page);
});

test("the Preview box turns it off for the session", async ({ page }) => {
  test.setTimeout(240_000);
  await openPart(page, "Preview off", seedCube);
  await page.getByTestId("new-chamfer").click();
  await page.getByTestId("chamfer-distance").fill("2");
  await pick(page, "10, 0, 20");
  await shown(page);
  await page.getByTestId("chamfer-preview-toggle").click();
  await notShown(page);

  await page.reload();
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 90_000,
  });
  await page.getByTestId("new-fillet").click();
  const box = page.getByTestId("fillet-preview-toggle");
  await expect(box).toHaveAttribute("aria-checked", "false");
  await page.getByTestId("fillet-radius").fill("2");
  await pick(page, "10, 0, 20");
  await expect(page.getByTestId("fillet-pick-row-0")).toContainText("convex");
  await notShown(page);

  // On a scene that is otherwise settled, each change has to draw itself: the
  // preview arriving (in the convex tint), going, and a hovered row's edge.
  await waitForCameraStill(page, { timeoutMs: 90_000 });
  await page.mouse.move(5, 5);
  await waitForFrames(page, 4);
  const plain = await canvasLook(page);
  await box.click();
  await shown(page);
  await expect
    .poll(async () => (await canvasLook(page)).orange, { timeout: 30_000 })
    .toBeGreaterThan(plain.orange + 50);
  await box.click();
  await notShown(page);
  await expect
    .poll(async () => (await canvasLook(page)).image, { timeout: 30_000 })
    .toBe(plain.image);
  await page.getByTestId("fillet-pick-row-0").hover();
  await expect
    .poll(async () => (await canvasLook(page)).image, { timeout: 30_000 })
    .not.toBe(plain.image);
  await page.mouse.move(5, 5);
  await expect
    .poll(async () => (await canvasLook(page)).image, { timeout: 30_000 })
    .toBe(plain.image);
});

test("a section cuts the previewed body as it cuts the part", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await openPart(page, "Preview section", seedCube);
  // An edge ACROSS the front section: half of its round is on the kept side.
  const look = async () => {
    await page.getByTestId("new-fillet").click();
    await page.getByTestId("fillet-radius").fill("4");
    await pick(page, "20, 10, 20");
    await shown(page);
    await page.mouse.move(5, 5);
    await waitForCameraStill(page, { timeoutMs: 90_000 });
    await waitForFrames(page, 6);
    const { orange } = await canvasLook(page);
    const cap = await countTokenPixels(page, section.capFill, 10);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("fillet-editor")).toHaveCount(0);
    return { orange, cap };
  };
  const whole = await look();
  await page.getByTestId("inspect-more").click();
  await page.getByTestId("section-tool").click();
  await expect(page.getByTestId("section-readout")).toHaveAttribute(
    "data-offset-mm",
    "-10",
  );
  const cut = await look();
  expect(whole.cap).toBeLessThan(200);
  expect(cut.cap).toBeGreaterThan(2_000);
  expect(cut.orange).toBeGreaterThan(50);
  expect(cut.orange).toBeLessThan(whole.orange * 0.8);
});
