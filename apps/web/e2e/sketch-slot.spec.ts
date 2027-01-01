import { mkdirSync } from "node:fs";

import { expect, test, type Page } from "./fixtures";
import { createFeature, rectangleSketch } from "./partSeed";
import {
  calibratePlane,
  clickPlane,
  enterSketch,
  hoverPlane,
  type PlaneMapper,
} from "./planeMap";
import { createPartViaApi, seedSession } from "./support";

/**
 * SKETCH-SLOT: center, center, width, as Fusion's Center to Center Slot and
 * SolidWorks' Straight Slot. Drawn by clicks and by typing, moved by one end,
 * resized, undone, and cut through a plate whose volume is worked by hand.
 */
interface Pt {
  x: number;
  y: number;
}
interface Entity {
  id: string;
  kind: string;
  construction?: boolean;
  start: Pt;
  end: Pt;
  center: Pt;
}

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

const PLATE = { w: 90, h: 50, t: 8 };

/** Pictures, for a run that names a folder for them. */
async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env["SLOT_SHOTS"];
  if (dir === undefined) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: `${dir}/${name}.png` });
}

async function settled(page: Page): Promise<void> {
  const solve = page.getByTestId("dro-solve");
  await expect(solve).not.toHaveText(/SOLVING/, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  await expect(solve).not.toHaveText(/SOLVING|OVER|CONFLICT/i);
}

/** The slot sketch as the kernel solved it. */
async function solved(page: Page, token: string, partId: string) {
  const response = await page.request.post(`/api/v1/parts/${partId}/evaluate`, {
    data: {},
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await response.json()) as {
    features: {
      status: string;
      data?: { dof?: number; entities?: Entity[] };
    }[];
  };
  const sketch = body.features[2];
  expect(sketch?.status).toBe("ok");
  const entities = sketch?.data?.entities ?? [];
  const center = entities.find((e) => e.kind === "line" && e.construction);
  const arcs = entities.filter((e) => e.kind === "arc");
  if (center === undefined) throw new Error("no center line");
  return {
    dof: sketch?.data?.dof,
    distance: Math.hypot(
      center.end.x - center.start.x,
      center.end.y - center.start.y,
    ),
    end: center.end,
    widths: arcs.map(
      (a) => 2 * Math.hypot(a.start.x - a.center.x, a.start.y - a.center.y),
    ),
  };
}

/** A 90 x 50 x 8 plate about the origin, and a sketch open on its bottom. */
async function openOnPlate(page: Page) {
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Slotted plate");
  const sketch = await createFeature(page, token, part.id, {
    name: "Outline",
    feature: {
      type: "sketch",
      version: 1,
      params: rectangleSketch(-PLATE.w / 2, -PLATE.h / 2, PLATE.w, PLATE.h),
    },
    expected_tree_version: 0,
  });
  await createFeature(page, token, part.id, {
    name: "Plate",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketch.feature.id },
        distance_mm: PLATE.t,
        operation: "add",
        direction: "normal",
        merge: true,
      },
    },
    expected_tree_version: sketch.tree_version,
  });
  await page.goto(`/parts/${part.id}`);
  await enterSketch(page, "XY");
  const at: PlaneMapper = await calibratePlane(
    page,
    { x: 600, y: 300 },
    { x: 800, y: 500 },
  );
  return { token, partId: part.id, at };
}

const glyphs = (page: Page, kind: string) =>
  page.locator(`[data-testid^="glyph-"][data-kind="${kind}"]`);

test("a slot by clicks: free to move and size, moved by an end, undone", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const { token, partId, at } = await openOnPlate(page);
  await page.keyboard.press("o");
  await expect(page.getByTestId("tool-slot")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await clickPlane(page, at, { x: -18, y: 11 });
  await hoverPlane(page, at, { x: 12, y: 11 });
  await expect(page.getByTestId("draw-dimensions")).toContainText(/L\s*30/);
  await clickPlane(page, at, { x: 12, y: 11 });
  await hoverPlane(page, at, { x: 4, y: 15 });
  await expect(page.getByTestId("draw-dimensions")).toContainText(/W\s*8/);
  await clickPlane(page, at, { x: 4, y: 15 });
  await expect(page.getByTestId("sketch-save")).toContainText("5 entities");
  await expect(glyphs(page, "tangent").first()).toBeVisible();
  // The box stays up for what was clicked: the width, made 9.
  await page.keyboard.type("9");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await settled(page);

  // Of 5, level and width are taken: place (2) and length are left.
  const drawn = await solved(page, token, partId);
  expect(drawn.dof).toBe(3);
  expect(drawn.distance).toBeCloseTo(30, 6);
  for (const width of drawn.widths) expect(width).toBeCloseTo(9, 6);

  // Drop the level, then move one end: it stays a slot, now on a slope.
  await glyphs(page, "horizontal").first().click();
  await page.keyboard.press("Delete");
  await expect(glyphs(page, "horizontal")).toHaveCount(0);
  await settled(page);
  await clickPlane(page, at, { x: 12, y: 11 });
  await expect(page.getByTestId("selection-readout")).toContainText("1 pt");
  await page.keyboard.type("22");
  await page.keyboard.press("Tab");
  await page.keyboard.type("-9");
  await page.keyboard.press("Enter");
  await settled(page);
  const moved = await solved(page, token, partId);
  expect(moved.dof).toBe(4);
  expect(moved.end.x).toBeCloseTo(22, 6);
  expect(moved.end.y).toBeCloseTo(-9, 6);
  for (const width of moved.widths) expect(width).toBeCloseTo(9, 6);

  // Move, level, slot: three steps back to an empty sketch.
  for (let step = 0; step < 3; step += 1) {
    await page.keyboard.press("Control+z");
  }
  await expect(page.getByTestId("sketch-save")).not.toContainText("5 entities");
  await expect(glyphs(page, "tangent")).toHaveCount(0);
});

test("a typed slot keeps its sizes, and cuts a plate to the right volume", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const { token, partId, at } = await openOnPlate(page);
  await page.getByTestId("tool-slot").click();
  await clickPlane(page, at, { x: 0, y: 0 });
  await hoverPlane(page, at, { x: 22, y: 5 });
  await page.keyboard.type("30");
  await page.keyboard.press("Tab");
  await page.keyboard.type("0");
  await expect(page.getByTestId("draw-dimension-length")).toHaveValue("30");
  await expect(page.getByTestId("draw-dimension-angle")).toHaveValue("0");
  await shot(page, "mid-draw-typed");
  await page.keyboard.press("Enter");
  await hoverPlane(page, at, { x: 20, y: 7 });
  await page.keyboard.type("10");
  await expect(page.getByTestId("draw-dimension-width")).toHaveValue("10");
  await shot(page, "mid-draw-width");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("draw-dimensions")).toHaveCount(0);

  // One undo takes the typed slot whole, and one redo brings it back.
  await page.keyboard.press("Control+z");
  await expect(glyphs(page, "tangent")).toHaveCount(0);
  await expect(glyphs(page, "distance")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  await page.keyboard.press("Escape");
  await settled(page);
  await expect(page.getByTestId("dro-solve")).toHaveAttribute(
    "data-fully-defined",
    "true",
    { timeout: 30_000 },
  );
  await page.mouse.move(960, 600);
  await shot(page, "finished");

  // The width, from 10 to 12.
  const width = glyphs(page, "point_line_distance");
  await expect(width).toHaveText(/^10/);
  await width.click();
  const input = page.getByTestId("dimension-input");
  await input.fill("12");
  await input.press("Enter");
  await expect(width).toHaveText(/^12/);
  await settled(page);
  const sized = await solved(page, token, partId);
  expect(sized.dof).toBe(0);
  expect(sized.distance).toBeCloseTo(30, 6);
  for (const wide of sized.widths) expect(wide).toBeCloseTo(12, 6);

  await page.keyboard.press("Escape");
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0);
  await page.getByTestId("new-extrude").click();
  await page.getByTestId("extrude-op-cut").click();
  await page.getByTestId("extrude-extent").selectOption("through_all_both");
  await page.getByTestId("extrude-submit").click();
  await expect(page.getByTestId("feature-row")).toHaveCount(4);
  const volume = async () =>
    Number(
      (await page.getByTestId("prop-volume").innerText())
        .replace(/,/g, "")
        .match(/\d+(\.\d+)?/)?.[0],
    );
  const slot = 30 * 12 + (Math.PI * 12 ** 2) / 4; // 473.097 mm2
  const left = PLATE.w * PLATE.h * PLATE.t - slot * PLATE.t; // 32,215.2 mm3
  await expect
    .poll(async () => Math.abs((await volume()) - left), { timeout: 30_000 })
    .toBeLessThan(0.5);
});
