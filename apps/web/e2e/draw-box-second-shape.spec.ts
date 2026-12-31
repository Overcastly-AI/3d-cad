import { expect, test, type Page } from "./fixtures";

import { calibratePlane, enterSketch, type PlaneMapper } from "./planeMap";
import { createPartViaApi, expectSketchEntities, seedSession } from "./support";

/**
 * DRAW-BOX-SECOND-SHAPE (BENCH-3, the duct): a second rectangle started from
 * the same point as the first opened its Height box with the FIRST rectangle's
 * text in it, so `56 Tab 56 Enter` after a 100 x 100 drew 56 x 10056 and said
 * nothing. Two shapes from one point (concentric profiles) is everyday work.
 */

interface Point {
  x: number;
  y: number;
}

async function startShape(
  page: Page,
  at: PlaneMapper,
  tool: string,
  from: Point,
  to: Point,
): Promise<void> {
  const button = page.getByTestId(`tool-${tool}`);
  if ((await button.getAttribute("aria-pressed")) !== "true") {
    await button.click();
  }
  await expect(button).toHaveAttribute("aria-pressed", "true");
  const a = at(from);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.waitForTimeout(90);
  await page.mouse.up();
  const b = at(to);
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2);
  await page.mouse.move(b.x, b.y);
  await expect(page.getByTestId("draw-dimensions")).toHaveAttribute(
    "data-state",
    "live",
  );
}

/** `value Tab value`, checking that each box holds that and nothing else. */
async function typeSize(page: Page, w: string, h: string): Promise<void> {
  await page.keyboard.type(w);
  await expect(page.getByTestId("draw-dimension-width")).toHaveValue(w);
  await expect(page.getByTestId("draw-dimension-height")).toHaveValue("");
  await page.keyboard.press("Tab");
  await page.keyboard.type(h);
  await expect(page.getByTestId("draw-dimension-height")).toHaveValue(h);
}

/** The dimension values on the sheet, sorted. */
const values = async (page: Page): Promise<string[]> =>
  (
    await page
      .locator('[data-testid^="glyph-"][data-kind="distance"]')
      .allInnerTexts()
  )
    .map((text) => text.trim())
    .sort();

async function openSketch(page: Page, name: string): Promise<PlaneMapper> {
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, name);
  await page.goto(`/parts/${part.id}`);
  await enterSketch(page, "XY");
  return calibratePlane(page, { x: 700, y: 600 }, { x: 1000, y: 400 });
}

for (const tool of ["rect", "center_rect"]) {
  test(`a second ${tool} from the same point starts with empty size boxes`, async ({
    page,
  }) => {
    test.slow();
    const at = await openSketch(page, `Second ${tool}`);
    const from = { x: 10, y: 10 };
    const to = { x: 32, y: 24 };
    for (const [w, h] of [
      ["40", "30"],
      ["26", "18"],
    ] as const) {
      await startShape(page, at, tool, from, to);
      await typeSize(page, w, h);
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("draw-dimensions")).toHaveCount(0);
    }
    await expect.poll(() => values(page)).toEqual(["18", "26", "30", "40"]);
  });
}

test("sizes typed into a shape that was given up do not reach the next one", async ({
  page,
}) => {
  test.slow();
  const at = await openSketch(page, "Given up");
  const from = { x: 10, y: 10 };
  const to = { x: 32, y: 24 };

  // Escape in the box abandons the typing, not the rubber band.
  await startShape(page, at, "rect", from, to);
  await typeSize(page, "40", "30");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("draw-dimensions")).toHaveAttribute(
    "data-state",
    "live",
  );
  await typeSize(page, "26", "18");

  // Another tool mid-typing gives the whole shape up.
  await page.getByTestId("tool-circle").click();
  await startShape(page, at, "rect", from, to);
  await typeSize(page, "24", "16");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("draw-dimensions")).toHaveCount(0);
  await expectSketchEntities(page, 4);
  await expect.poll(() => values(page)).toEqual(["16", "24"]);
});
