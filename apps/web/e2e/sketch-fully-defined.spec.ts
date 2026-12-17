import { expect, test, type Page } from "./fixtures";

import { calibratePlane, enterSketch } from "./planeMap";
import {
  createPartViaApi,
  SCREENSHOT_DIR,
  seedSession,
  waitForFrames,
} from "./support";

/**
 * FULLY-DEFINED COLOURING (benchmark 2026-12, bracket note 6, top-15 item 12).
 *
 * At DOF 0 the lines used to stay the same white as at DOF 8; the only signal
 * was the DRO's text. SolidWorks draws free geometry blue and defined geometry
 * black, Fusion likewise. Here free geometry is `sketch.underDefinedInk` and a
 * sketch the solver pins at DOF 0 settles into `sketch.definedInk` (the plain
 * scribe, the dark ground's "black"). The verdict is the solver's, on the
 * buffer it solved: a new line drawn into a defined sketch is blue again.
 *
 * The screenshots are taken before any colour assertion, so the pre-change
 * tree produces its half of the before/after pair.
 */

/**
 * Canvas pixels whose hue is the under-defined BLUE: blue-dominant and bright.
 * Not an exact-token count: a 1 px GL line lands on its token only where it
 * covers a whole pixel (sketch-visibility.spec.ts, SPEC-4), so the census is
 * by hue. Nothing else in an empty sketch is blue: the grid is grey, the
 * origin and points are brass, the defined ink is near-white.
 */
async function bluePixels(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(
      '[data-testid="viewport"] canvas',
    );
    if (!canvas) return 0;
    const probe = document.createElement("canvas");
    probe.width = canvas.width;
    probe.height = canvas.height;
    const ctx = probe.getContext("2d");
    if (!ctx) return 0;
    ctx.drawImage(canvas, 0, 0);
    const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] ?? 0;
      const b = data[i + 2] ?? 0;
      if (b > 150 && b - r > 60) count += 1;
    }
    return count;
  });
}

const SHOTS = `${SCREENSHOT_DIR}/sketch-defined-ink`;
const SUFFIX = process.env.SHOT_SUFFIX ?? "after";

async function type(page: Page, text: string): Promise<void> {
  for (const key of text) await page.keyboard.press(key);
}

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

test("a sketch at DOF 0 changes ink, and new free geometry turns it back", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Defined ink");
  await page.goto(`/parts/${part.id}`);
  await enterSketch(page, "XY");
  const at = await calibratePlane(page, { x: 500, y: 450 }, { x: 800, y: 300 });
  const dofCell = page.getByTestId("dro-solve");

  // A line started ON the origin (grounded), typed 40 at 30°: a length and an
  // angle to the X axis, so nothing in it can move. Off both axes, so its ink
  // is not drawn over the sketch frame's own lines.
  await page.keyboard.press("l");
  const origin = at({ x: 0, y: 0 });
  await page.mouse.move(origin.x + 3, origin.y + 3);
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.click(origin.x, origin.y);
  const aim = at({ x: 20, y: 12 });
  await page.mouse.move(aim.x, aim.y);
  await type(page, "40");
  await page.keyboard.press("Tab");
  await type(page, "30");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(dofCell).toHaveText("DOF 0 · CONVERGED", { timeout: 20_000 });
  await page.mouse.move(40, 400);
  await waitForFrames(page, 6);
  await page.screenshot({ path: `${SHOTS}/defined-${SUFFIX}.png` });

  await expect(dofCell).toHaveAttribute("data-fully-defined", "true");
  const definedBlue = await bluePixels(page);

  // A second, free line: the sketch can move again, so it is all blue.
  await page.keyboard.press("l");
  for (const p of [
    { x: 10, y: 20 },
    { x: 30, y: 32 },
  ]) {
    const s = at(p);
    await page.mouse.move(s.x + 3, s.y + 3);
    await page.mouse.move(s.x, s.y);
    await page.mouse.click(s.x, s.y);
  }
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(dofCell).toContainText("UNDER-CONSTRAINED", {
    timeout: 20_000,
  });
  await page.mouse.move(40, 400);
  await waitForFrames(page, 6);
  await page.screenshot({ path: `${SHOTS}/under-defined-${SUFFIX}.png` });

  await expect(dofCell).toHaveAttribute("data-fully-defined", "false");
  // Both lines turn blue: far more blue than the defined sketch had (none).
  await expect
    .poll(() => bluePixels(page), { timeout: 10_000 })
    .toBeGreaterThan(definedBlue + 200);
  expect(definedBlue).toBeLessThan(20);
});
