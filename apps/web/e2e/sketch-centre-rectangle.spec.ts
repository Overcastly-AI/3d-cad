import { mkdirSync } from "node:fs";

import { expect, test, type Page } from "./fixtures";
import {
  calibratePlane,
  clickPlane,
  enterSketch,
  hoverPlane,
  type PlaneMapper,
} from "./planeMap";
import { createPartViaApi, SCREENSHOT_DIR, seedSession } from "./support";

/**
 * CENTRE-RECTANGLE: click the centre, then a corner, with typed sizes, as
 * Fusion's Center Rectangle and SolidWorks'. The construction diagonals and the
 * centre point keep it centred: through a size edit, and after a corner is
 * rounded (the fillet takes the corner a diagonal ends on, so that end moves to
 * the virtual sharp instead of coming loose).
 */
interface Pt {
  x: number;
  y: number;
}
interface Entity {
  id: string;
  kind: string;
  construction?: boolean;
  start?: Pt;
  end?: Pt;
}

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

async function shot(page: Page, name: string): Promise<void> {
  if (process.env["UPDATE_SCREENSHOTS"] !== "1") return;
  const dir = `${SCREENSHOT_DIR}/centre-rectangle`;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: `${dir}/${name}.png` });
}

async function settled(page: Page): Promise<void> {
  await expect(page.getByTestId("dro-solve")).not.toHaveText(/SOLVING/, {
    timeout: 30_000,
  });
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("dro-solve")).not.toHaveText(/OVER|CONFLICT/i);
}

/** The solved outline's box, from the kernel's own evaluation. */
async function outline(page: Page, token: string, partId: string) {
  const response = await page.request.post(`/api/v1/parts/${partId}/evaluate`, {
    data: {},
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await response.json()) as {
    features: { status: string; data?: { entities?: Entity[] } }[];
  };
  expect(body.features[0]?.status).toBe("ok");
  const ends = (body.features[0]?.data?.entities ?? [])
    .filter((e) => e.kind === "line" && e.construction !== true)
    .flatMap((e) => [e.start as Pt, e.end as Pt]);
  const xs = ends.map((p) => p.x);
  const ys = ends.map((p) => p.y);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    bottom: Math.min(...ys),
    top: Math.max(...ys),
  };
}

async function setWidth(page: Page, from: string, to: string): Promise<void> {
  const lengths = page.locator('[data-testid^="glyph-"][data-kind="distance"]');
  await lengths.filter({ hasText: new RegExp(`^${from}$`) }).click();
  const input = page.getByTestId("dimension-input");
  await expect(input).toBeVisible();
  await input.fill(to);
  await input.press("Enter");
  await expect(lengths.filter({ hasText: new RegExp(`^${to}$`) })).toHaveCount(
    1,
  );
}

test("a centre rectangle takes typed sizes and stays centred", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Centred plate");
  await page.goto(`/parts/${part.id}`);
  await enterSketch(page, "XY");
  const at: PlaneMapper = await calibratePlane(
    page,
    { x: 600, y: 300 },
    { x: 800, y: 500 },
  );

  await page.getByTestId("tool-center_rect").click();
  await clickPlane(page, at, { x: 0, y: 0 });
  await hoverPlane(page, at, { x: 33, y: 21 });
  // The box reads the full sizes, not half of them.
  await expect(page.getByTestId("draw-dimensions")).toContainText(/66.*42/);
  await shot(page, "drawing");
  await page.keyboard.type("80");
  await page.keyboard.press("Tab");
  await page.keyboard.type("50");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("sketch-save")).toContainText("7 entities");
  await settled(page);
  // Two sizes, and the centre on the origin: nothing is left to drag.
  await expect(page.getByTestId("dro-solve")).toHaveAttribute(
    "data-fully-defined",
    "true",
    { timeout: 30_000 },
  );
  await shot(page, "typed-80x50");

  await setWidth(page, "80", "100");
  await settled(page);

  // Round the top-right corner, where the first diagonal ends.
  await page.getByTestId("tool-fillet").click();
  await clickPlane(page, at, { x: 10, y: 25 });
  await clickPlane(page, at, { x: 50, y: 5 });
  await expect(page.getByTestId("corner-editor")).toBeVisible();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("5");
  await page.keyboard.press("Enter");
  await expect(
    page.locator('[data-testid^="glyph-"][data-kind="radius"]'),
  ).toHaveCount(1);
  await settled(page);
  await page.keyboard.press("Escape");
  await setWidth(page, "100", "70");
  await settled(page);
  await expect(page.getByTestId("dro-solve")).toHaveAttribute(
    "data-fully-defined",
    "true",
    { timeout: 30_000 },
  );
  await shot(page, "rounded-corner-70x50");

  await page.keyboard.press("Escape");
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0);
  const box = await outline(page, token, part.id);
  expect(box.left).toBeCloseTo(-35, 6);
  expect(box.right).toBeCloseTo(35, 6);
  expect(box.bottom).toBeCloseTo(-25, 6);
  expect(box.top).toBeCloseTo(25, 6);
});
