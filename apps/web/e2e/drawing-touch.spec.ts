import { expect, type Locator, type Page, test } from "./fixtures";

import { centreMm, dim, layOutPlate, sideEdge } from "./drawingBench";
import { middleOf, type Point, swipe, touch } from "./menuFlow";
import { seedSession } from "./support";

/**
 * Dragging on a drawing with a finger: a dimension, a view and a note go all the
 * way, a drag that is taken away puts them back, and two fingers still zoom the
 * page.
 */

test.use({ hasTouch: true, viewport: { width: 1280, height: 800 } });

const grab = (page: Page) => page.getByTestId("dimension-grab");
const iso = (page: Page) =>
  page.locator('[data-testid="drawing-view"][data-view="iso"]');
/** Its name moves with it, and is no wider while its frame shows. */
const isoLabel = (page: Page) => iso(page).getByTestId("drawing-view-label");
const note = (page: Page) => page.getByTestId("note-grab");
const undo = (page: Page) => page.getByTestId("undo-button");

async function bench(page: Page) {
  const { token } = await seedSession(page);
  await layOutPlate(page, token);
  await (await sideEdge(page, "left")).click();
  await page.getByTestId("dimension-type-linear").click();
  await page.keyboard.press("Enter");
  await expect(dim(page, "60")).toHaveCount(1, { timeout: 30_000 });
  await page.getByTestId("note-input").fill("DEBURR");
  await page.getByTestId("note-add").click();
  await expect(note(page)).toHaveCount(1, { timeout: 30_000 });
  await page.waitForLoadState("networkidle");
}

const by = (at: Point, x: number, y: number): Point => ({
  x: at.x + x,
  y: at.y + y,
});

/** Empty paper inside the view's frame: the plate that drags it. */
async function onPlate(page: Page): Promise<Point> {
  const box = await iso(page).getByTestId("drawing-view-drag").boundingBox();
  if (box === null) throw new Error("no view");
  return { x: box.x + 12, y: box.y + box.height - 12 };
}

const things: [
  string,
  (page: Page) => Locator,
  (page: Page) => Promise<Point>,
][] = [
  ["dimension", grab, (page) => middleOf(grab(page))],
  ["view", isoLabel, onPlate],
  ["note", note, (page) => middleOf(note(page))],
];

for (const [name, thing, press] of things) {
  test(`a ${name} follows a finger all the way, in one undo step`, async ({
    page,
  }) => {
    await bench(page);
    const before = await centreMm(thing(page));
    const at = await press(page);
    // Left, for a dimension moves only square to what it measures.
    await touch(page, swipe(at, by(at, -25, 0)));
    await expect(page.getByRole("menu")).toHaveCount(0);
    // A dimension's line goes under the finger, and its value sits beside it.
    const near = name === "dimension" ? 3 : 1;
    const wanted = before.x - 25 * before.perPx;
    await expect
      .poll(async () => (await centreMm(thing(page))).x, { timeout: 30_000 })
      .toBeLessThan(wanted + near);
    expect((await centreMm(thing(page))).x).toBeGreaterThan(wanted - near);
    await expect(page.getByTestId("dimension-ghost")).toHaveCount(0);
    await expect(undo(page)).toBeEnabled({ timeout: 30_000 });
    await page.waitForLoadState("networkidle");
    await undo(page).click();
    await expect
      .poll(async () => (await centreMm(thing(page))).x, { timeout: 30_000 })
      .toBeCloseTo(before.x, 0);
  });

  test(`a ${name} goes back when its drag is taken away`, async ({ page }) => {
    await bench(page);
    let writes = 0;
    page.on("request", (request) => {
      if (request.method() === "PATCH") writes += 1;
    });
    const before = await centreMm(thing(page));
    const at = await press(page);
    await touch(page, swipe(at, by(at, -25, 0)), "cancel");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.getByTestId("dimension-ghost")).toHaveCount(0);
    await expect
      .poll(async () => (await centreMm(thing(page))).x)
      .toBeCloseTo(before.x, 1);
    await expect(undo(page)).toBeEnabled();
    await page.waitForTimeout(300);
    expect(writes).toBe(0);

    // And the next drag is an ordinary one.
    await touch(page, swipe(at, by(at, -25, 0)));
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect
      .poll(async () => (await centreMm(thing(page))).x, { timeout: 30_000 })
      .toBeLessThan(before.x - 20 * before.perPx);
  });
}

test.describe("two fingers", () => {
  test.use({ isMobile: true });

  for (const [name, thing, press] of things) {
    test(`zoom and pan the page from a ${name}, and move nothing`, async ({
      page,
    }) => {
      await bench(page);
      const seen = () =>
        page.evaluate(() => {
          const v = window.visualViewport!;
          return { scale: v.scale, left: v.pageLeft };
        });
      const was = await seen();
      const before = await centreMm(thing(page));
      const at = await press(page);
      // The first finger has begun a drag when the second comes down.
      await touch(page, [
        [at],
        [by(at, -10, 0)],
        ...Array.from({ length: 12 }, (_, i) => [
          by(at, -10 - i * 8, 0),
          by(at, 60 + i * 8, 0),
        ]),
      ]);
      await expect
        .poll(async () => (await seen()).scale)
        .toBeGreaterThan(was.scale * 1.3);
      expect((await centreMm(thing(page))).x).toBeCloseTo(before.x, 1);
      await expect(page.getByTestId("dimension-ghost")).toHaveCount(0);
      await expect(undo(page)).toBeEnabled();

      const middle = { x: 640, y: 400 };
      const { left } = await seen();
      const across = (way: number) =>
        Array.from({ length: 12 }, (_, i) => [
          by(middle, way * i * 10, -40),
          by(middle, way * i * 10, 40),
        ]);
      await touch(page, across(left > 60 ? 1 : -1));
      await expect
        .poll(async () => Math.abs((await seen()).left - left))
        .toBeGreaterThan(20);
    });
  }
});

test("one finger still scrolls the panel beside the sheet", async ({
  page,
}) => {
  await bench(page);
  const panel = page.getByTestId("notes-panel");
  await page.getByTestId("drawing-view-row").first().scrollIntoViewIfNeeded();
  const top = async () => (await panel.boundingBox())!.y;
  const before = await top();
  const at = await middleOf(page.getByTestId("drawing-view-row").last());
  await touch(page, swipe(at, by(at, 0, -120)));
  await expect.poll(top).toBeLessThan(before - 40);
});
