import { readFile } from "node:fs/promises";

import {
  centreMm,
  cutThrough,
  dim,
  layOutPlate,
  openDimension,
  sideEdge,
} from "./drawingBench";
import { expect, test, type Locator, type Page } from "./fixtures";
import { clickExport, closeOutput } from "./header";
import { seedSession } from "./support";

/**
 * A dimension prints where it was dropped (DRAW-DROP): new or picked up again, on
 * every side of the view, in a section and at another scale; on the sheet, in the
 * SVG and in the PDF. `test_drawings_drop.py` does it for every kind on the server.
 */

type Line = [number, number, number, number];

const view = (page: Page, name: string) =>
  page.locator(`[data-testid="drawing-view"][data-view="${name}"]`);

/** The pointer at a point of the paper, given in sheet millimetres. */
async function pointer(page: Page, x: number, y: number) {
  const at = await page.getByTestId("drawing-sheet").evaluate(
    (svg, mm) => {
      const p = new DOMPoint(mm.x, mm.y).matrixTransform(
        (svg as unknown as SVGSVGElement).getScreenCTM()!,
      );
      return { x: p.x, y: p.y };
    },
    { x, y },
  );
  await page.mouse.move(at.x, at.y, { steps: 4 });
}

/** The straight lines of a printed dimension, in sheet millimetres. */
const linesOf = (what: Locator) =>
  what
    .locator("line")
    .evaluateAll((all) =>
      all.map((l) =>
        ["x1", "y1", "x2", "y2"].map((n) => Number(l.getAttribute(n))),
      ),
    ) as Promise<Line[]>;

/** The line that runs along `axis` at `level`, if there is one. */
const lineAt = (lines: Line[], axis: "x" | "y", level: number) =>
  lines.find(([x1, y1, x2, y2]) =>
    axis === "x"
      ? Math.abs(y1 - level) < 0.3 && Math.abs(y2 - level) < 0.3
      : Math.abs(x1 - level) < 0.3 && Math.abs(x2 - level) < 0.3,
  );

/** The dimension `value` prints its line at `level`, on the sheet and on paper. */
async function printsAt(
  page: Page,
  value: string,
  axis: "x" | "y",
  level: number,
) {
  await expect(page.getByTestId("dimension-ghost")).toHaveCount(0, {
    timeout: 30_000,
  });
  await expect
    .poll(async () =>
      lineAt(await linesOf(dim(page, value)), axis, level) ? "there" : "no",
    )
    .toBe("there");
  const line = lineAt(await linesOf(dim(page, value)), axis, level)!;
  const same = (other: number[]) =>
    other.every((n, i) => Math.abs(n - line[i]!) < 0.02);

  const issued = async (format: "svg" | "pdf" | "dxf") => {
    const download = page.waitForEvent("download");
    await clickExport(page, format);
    const file = await readFile(await (await download).path(), "latin1");
    await closeOutput(page);
    return file;
  };
  const svg = [...(await issued("svg")).matchAll(/<line[^>]*>/g)].map(([tag]) =>
    ["x1", "y1", "x2", "y2"].map((n) =>
      Number(new RegExp(`${n}="([^"]*)"`).exec(tag)?.[1]),
    ),
  );
  expect(svg.some(same)).toBe(true);
  const pdf = [
    ...(await issued("pdf")).matchAll(/n (\S+) (\S+) m (\S+) (\S+) l S/g),
  ].map((m) => m.slice(1, 5).map((n) => (Number(n) * 25.4) / 72));
  expect(pdf.some(same)).toBe(true);
}

/** Pick a placed dimension up by its value and drop it at a point of the paper. */
async function drag(page: Page, value: string, x: number, y: number) {
  const id = await dim(page, value).getAttribute("data-dimension-id");
  await page
    .locator(`[data-testid="dimension-grab"][data-dimension-id="${id}"]`)
    .hover();
  await page.mouse.down();
  await pointer(page, x, y);
  await page.mouse.up();
}

/** The same through the panel's Move, for a value under another view's frame. */
async function moveTo(page: Page, x: number, y: number) {
  await page.getByTestId("dimension-move").click();
  await pointer(page, x, y);
  await page.mouse.down();
  await page.mouse.up();
}

/** The view's part, as its outermost pickable edges run (sheet mm). */
async function boxOf(page: Page, name: string) {
  const edges = page.locator(
    `[data-testid="drawing-pick-edge"][data-view="${name}"][data-primitive="line"]`,
  );
  const at = await Promise.all((await edges.all()).map(centreMm));
  const xs = at.map((p) => p.x);
  const ys = at.map((p) => p.y);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

test("an overall size prints where it is dropped, on every side", async ({
  page,
}) => {
  const account = await seedSession(page);
  await layOutPlate(page, account.token);
  const box = await boxOf(page, "top");
  const middle = (box.left + box.right) / 2;

  // New: dropped above the view, which is not where it opens.
  await (await sideEdge(page, "left")).click();
  await page.getByTestId("dimension-type-start_edge_to_edge").click();
  await (await sideEdge(page, "right")).click();
  await page.getByTestId("dimension-type-edge_to_edge").click();
  await pointer(page, middle, box.top - 18.4);
  await page.mouse.down();
  await page.mouse.up();
  await printsAt(page, "100", "x", box.top - 18.4);

  // Picked up again: below, above, and across the part.
  for (const level of [box.bottom + 12, box.top - 9, box.top + 5]) {
    await drag(page, "100", middle, level);
    await printsAt(page, "100", "x", level);
  }
});

test("a length prints where it is dropped", async ({ page }) => {
  const account = await seedSession(page);
  await layOutPlate(page, account.token);
  const box = await boxOf(page, "top");
  const middle = (box.top + box.bottom) / 2;

  await (await sideEdge(page, "right")).click();
  await page.getByTestId("dimension-type-linear").click();
  await page.keyboard.press("Enter");
  await expect(dim(page, "60")).toHaveCount(1, { timeout: 30_000 });
  for (const level of [box.left - 14, box.right + 9]) {
    await drag(page, "60", level, middle);
    await printsAt(page, "60", "y", level);
  }
});

test("a size between corners keeps its direction and tolerance wherever it goes", async ({
  page,
}) => {
  const account = await seedSession(page);
  await layOutPlate(page, account.token);
  const box = await boxOf(page, "top");

  // Between two opposite corners, the pointer above the view: across.
  const corners = page.locator(
    '[data-testid="drawing-pick-vertex"][data-view="top"]',
  );
  const at = await Promise.all((await corners.all()).map(centreMm));
  const nearest = (x: number, y: number) =>
    at.reduce(
      (best, p, i) =>
        Math.hypot(p.x - x, p.y - y) <
        Math.hypot(at[best]!.x - x, at[best]!.y - y)
          ? i
          : best,
      0,
    );
  for (const [x, y] of [
    [box.left, box.bottom],
    [box.right, box.top],
  ] as const) {
    const p = at[nearest(x, y)]!;
    await pointer(page, p.x, p.y);
    await page.mouse.down();
    await page.mouse.up();
  }
  await page.getByTestId("dimension-type-point_to_point").click();
  await pointer(page, (box.left + box.right) / 2, box.top - 11);
  await page.mouse.down();
  await page.mouse.up();
  await printsAt(page, "100", "x", box.top - 11);

  // Taken to the sides and round a corner it is still the 100, tolerance and all.
  await openDimension(page, "100");
  await page.getByTestId("dimension-tolerance-type").selectOption("symmetric");
  await page.getByTestId("dimension-plusMinus").fill("0.1");
  await page.getByTestId("dimension-properties-ok").click();
  await expect(dim(page, "100 ±0.1")).toHaveCount(1, { timeout: 30_000 });
  for (const [x, y] of [
    [box.left - 18, box.bottom - 20],
    [box.right + 18, box.top + 20],
    [box.left - 18, box.bottom + 13],
    [box.right + 18, box.top - 12],
  ] as const) {
    await moveTo(page, x, y);
    await printsAt(page, "100 ±0.1", "x", y);
  }
  // Another direction is asked for.
  await openDimension(page, "100 ±0.1");
  await page.getByTestId("dimension-direction").selectOption("vertical");
  await page.getByTestId("dimension-properties-ok").click();
  await expect(dim(page, "60 ±0.1")).toHaveCount(1, { timeout: 30_000 });
});

test("a size in a section prints where it is dropped, at half scale too", async ({
  page,
}) => {
  const account = await seedSession(page);
  await layOutPlate(page, account.token);
  await cutThrough(page, "lower");
  await expect(view(page, "section")).toHaveCount(1, { timeout: 30_000 });
  await page.waitForLoadState("networkidle");

  const uprights = page.locator(
    '[data-testid="drawing-pick-edge"][data-view="section"][data-primitive="line"]',
  );
  const side = async (which: "left" | "right") => {
    const box = await boxOf(page, "section");
    const at = await Promise.all((await uprights.all()).map(centreMm));
    return uprights.nth(at.findIndex((p) => Math.abs(p.x - box[which]) < 0.01));
  };
  await (await side("left")).click();
  await page.getByTestId("dimension-type-start_edge_to_edge").click();
  await (await side("right")).click();
  await page.getByTestId("dimension-type-edge_to_edge").click();
  const cut = await boxOf(page, "section");
  await pointer(page, (cut.left + cut.right) / 2, cut.top - 4);
  await page.mouse.down();
  await page.mouse.up();
  await printsAt(page, "100", "x", cut.top - 4);

  const bothSides = async () => {
    const box = await boxOf(page, "section");
    const middle = (box.left + box.right) / 2;
    for (const level of [box.bottom + 8, box.top - 4]) {
      await moveTo(page, middle, level);
      await printsAt(page, "100", "x", level);
    }
    return box.right - box.left;
  };
  const wide = await bothSides();
  await page.getByTestId("drawing-scale-select").selectOption("1:2");
  await expect
    .poll(async () => {
      const box = await boxOf(page, "section");
      return Math.round(box.right - box.left);
    })
    .toBe(50);
  expect(wide).not.toBeCloseTo(50, 0);
  await page.waitForLoadState("networkidle");
  await bothSides();
});
