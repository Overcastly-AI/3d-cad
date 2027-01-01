import { mkdir } from "node:fs/promises";

import {
  blockText,
  cell,
  centreMm,
  createPlate,
  cutThrough,
  dim,
  labels,
  layOutPlate,
  openDimension,
  sideEdge,
} from "./drawingBench";
import { expect, test, type Page } from "./fixtures";
import { quiet } from "./quiet";
import { seedSession } from "./support";

/**
 * The sheet's size and scale are changed on the finished drawing, where they are
 * shown; dimensions, sections and a hand-placed value stay with their geometry; and
 * a view is dragged along the line it is held on.
 */

const SHOTS = "../../docs/screenshots/drawings-setup";

test.use({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });

const view = (page: Page, name: string) =>
  page.locator(`[data-testid="drawing-view"][data-view="${name}"]`);

async function shot(page: Page, name: string) {
  if (!process.env.UPDATE_SCREENSHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("drawing-sheet")).toBeVisible();
  await expect(page.getByTestId("drawing-export-status")).toHaveText(
    /^(Ready|Partial)$/,
    { timeout: 60_000 },
  );
  await page.mouse.move(20, 990);
  await page.screenshot({
    path: `${SHOTS}/${name}.png`,
    animations: "disabled",
  });
}

const plateMm = (page: Page, name: string) =>
  centreMm(view(page, name).getByTestId("drawing-view-drag"));

/** Drag a view by its frame's lower-left corner, clear of any pick on it. */
async function dragView(page: Page, name: string, dx: number, dy: number) {
  const plate = view(page, name).getByTestId("drawing-view-drag");
  const box = (await plate.boundingBox())!;
  const x = box.x + 3;
  const y = box.y + box.height - 3;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
  await expect(view(page, name)).toHaveAttribute("data-placed", "true", {
    timeout: 30_000,
  });
  await expect(view(page, name)).toHaveAttribute("data-dragging", "false", {
    timeout: 30_000,
  });
}

test("move the finished bracket drawing from A4 to A3", async ({ page }) => {
  test.setTimeout(300_000);
  const account = await seedSession(page);
  const part = await createPlate(page, account.token);
  await page.goto("/drawings");
  await page.getByTestId("create-drawing-name").fill("Bracket plate");
  await page.getByTestId("create-drawing-submit").click();
  await page
    .getByTestId("drawing-row")
    .first()
    .getByTestId("drawing-open")
    .click();
  await page.getByTestId("drawing-part-select").selectOption(part.id);
  await page.getByTestId("drawing-size-select").selectOption("A4");
  await page.getByTestId("drawing-autolayout").click();
  const sheet = page.getByTestId("drawing-sheet");
  await expect(sheet).toBeVisible({ timeout: 30_000 });
  const scale = page.getByTestId("drawing-scale-select");
  const first = await scale.inputValue();

  // The overall width with a tolerance, and a section, on the A4 sheet.
  await (await sideEdge(page, "left")).click();
  await page.getByTestId("dimension-type-start_edge_to_edge").click();
  await (await sideEdge(page, "right")).click();
  await page.getByTestId("dimension-type-edge_to_edge").click();
  await page.keyboard.press("Enter");
  await openDimension(page, "100");
  await page.getByTestId("dimension-tolerance-type").selectOption("deviation");
  await page.getByTestId("dimension-upper").fill("0.1");
  await page.getByTestId("dimension-lower").fill("-0.05");
  await page.getByTestId("dimension-properties-ok").click();
  const width = dim(page, "100 +0.10/-0.05");
  await expect(width).toHaveCount(1, { timeout: 30_000 });
  await cutThrough(page, "lower");
  await expect
    .poll(() => labels(page), { timeout: 30_000 })
    .toEqual(["SECTION A-A"]);
  // The full title block, whose size and scale cells can be clicked.
  await cell(page, "short_title_block").click();
  await page.getByTestId("sheet-cell-editor").press("Escape");
  await expect(cell(page, "size")).toHaveCount(1, { timeout: 30_000 });
  await shot(page, "bracket-a4");

  // 1) A3, in the header: the paper changes, the scale and every value stay.
  await page.getByTestId("drawing-size-select").selectOption("A3");
  await expect(sheet).toHaveAttribute("viewBox", "0 0 420 297", {
    timeout: 30_000,
  });
  await expect(scale).toHaveValue(first);
  await expect(width).toHaveCount(1);
  expect(await labels(page)).toEqual(["SECTION A-A"]);
  expect(await blockText(page)).toContain("A3");

  // 2) 1:1, in the title block.
  await cell(page, "scale").click();
  await page.getByTestId("sheet-cell-select").selectOption("1:1");
  await expect(sheet).toHaveAccessibleName(/at 1:1/, { timeout: 30_000 });
  await expect(width).toHaveCount(1);
  await expect(page.getByTestId("sheet-issue-strip")).toHaveCount(0);
  await shot(page, "bracket-a3");

  await page.waitForLoadState("networkidle");
  await expect(sheet).toBeVisible();

  // 3) The right view only slides along the front view, and nothing else moves.
  const right = await plateMm(page, "right");
  const front = await plateMm(page, "front");
  await dragView(page, "right", 60, 80);
  const slid = await plateMm(page, "right");
  expect(slid.x).toBeGreaterThan(right.x + 5);
  expect(slid.y).toBeCloseTo(right.y, 0);
  const still = await plateMm(page, "front");
  expect(still.x).toBeCloseTo(front.x, 0);
  expect(still.y).toBeCloseTo(front.y, 0);

  // 4) Broken alignment frees it; restoring brings it back in line.
  const inLine = page
    .locator('[data-testid="drawing-view-row"][data-view="right"]')
    .getByTestId("view-aligned");
  await inLine.click();
  await expect(view(page, "right")).not.toHaveAttribute("data-held", /./, {
    timeout: 30_000,
  });
  await dragView(page, "right", 0, 60);
  await expect
    .poll(async () => (await plateMm(page, "right")).y)
    .toBeGreaterThan(right.y + 5);
  await inLine.click();
  await expect(view(page, "right")).toHaveAttribute("data-held", "y", {
    timeout: 30_000,
  });

  // 5) A view with a scale of its own says so under its name.
  await page
    .locator('[data-testid="drawing-view-row"][data-view="iso"]')
    .getByTestId("view-scale")
    .selectOption("1:2");
  await expect(
    view(page, "iso").getByTestId("drawing-view-label"),
  ).toContainText("(1:2)", { timeout: 30_000 });

  // 6) Too large a scale: the sheet says what does not fit and offers what would.
  await scale.selectOption("2:1");
  await expect(page.getByTestId("sheet-issue-strip")).toBeVisible({
    timeout: 30_000,
  });
  await expect(sheet).toHaveAccessibleName(/at 2:1/);
  const offer = page.getByTestId("sheet-fit-option").first();
  await expect(offer).toBeVisible({ timeout: 60_000 });
  await shot(page, "bracket-does-not-fit");
  await offer.click();
  await expect(page.getByTestId("sheet-issue-strip")).toHaveCount(0, {
    timeout: 60_000,
  });
  await expect(width).toHaveCount(1);

  // It is the drawing that changed, not the screen.
  const name = await sheet.getAttribute("aria-label");
  await page.reload();
  await expect(sheet).toHaveAttribute("aria-label", name!, { timeout: 30_000 });
});

test("a note goes with the paper to a smaller sheet and back", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const { token } = await seedSession(page);
  const part = await createPlate(page, token);
  await page.goto("/drawings");
  await page.getByTestId("create-drawing-name").fill("Bracket plate");
  await page.getByTestId("create-drawing-submit").click();
  await page
    .getByTestId("drawing-row")
    .first()
    .getByTestId("drawing-open")
    .click();
  await page.getByTestId("drawing-part-select").selectOption(part.id);
  await page.getByTestId("drawing-size-select").selectOption("A3");
  await page.getByTestId("drawing-autolayout").click();
  const sheet = page.getByTestId("drawing-sheet");
  await expect(sheet).toBeVisible({ timeout: 30_000 });

  // A note in the lower right of A3, a place A4 does not have.
  const drawing = `/api/v1/drawings/${page.url().split("/").pop()!}`;
  const headers = { Authorization: `Bearer ${token}` };
  const tree = await (await page.request.get(drawing, { headers })).json();
  const added = await page.request.post(
    `${drawing}/sheets/${tree.sheets[0].sheet.id}/annotations`,
    {
      headers,
      data: {
        annotation: {
          type: "note",
          text: "HEAT TREAT 58-62 HRC",
          position: { x_mm: 330, y_mm: 230 },
        },
        expected_version: tree.doc_version,
      },
    },
  );
  expect(added.ok(), await added.text()).toBe(true);
  await page.reload();
  const note = page.getByTestId("drawing-note");
  await expect(note).toHaveAttribute("x", "330", { timeout: 30_000 });

  const size = page.getByTestId("drawing-size-select");
  await size.selectOption("A4");
  await expect(sheet).toHaveAttribute("viewBox", "0 0 297 210", {
    timeout: 30_000,
  });
  const edge = await note.evaluate((node) => {
    const box = (node as SVGTextElement).getBBox();
    return box.x + box.width;
  });
  expect(edge).toBeLessThanOrEqual(287);
  // It lands on A4's title block, and the sheet says so.
  await expect(page.getByTestId("sheet-issue-strip")).toContainText(
    'NOTE "HEAT TREAT 58-62 HRC" RUNS INTO THE TITLE BLOCK',
  );

  await size.selectOption("A3");
  await expect(note).toHaveAttribute("x", "330", { timeout: 30_000 });
  await expect(note).toHaveAttribute("y", "230");
  await expect(page.getByTestId("sheet-issue-strip")).toHaveCount(0);
});

test("typing in the next cell survives the sheet being drawn again", async ({
  page,
}) => {
  const account = await seedSession(page);
  const part = await createPlate(page, account.token);
  await page.goto("/drawings");
  await page.getByTestId("create-drawing-name").fill("Bracket plate");
  await page.getByTestId("create-drawing-submit").click();
  await page
    .getByTestId("drawing-row")
    .first()
    .getByTestId("drawing-open")
    .click();
  await page.getByTestId("drawing-part-select").selectOption(part.id);
  await page.getByTestId("drawing-autolayout").click();
  const editor = page.getByTestId("sheet-cell-editor");
  await cell(page, "short_title_block").click({ timeout: 30_000 });
  await editor.press("Escape");
  await expect(cell(page, "part_number")).toHaveCount(1, { timeout: 30_000 });
  await page.waitForLoadState("networkidle");

  // The save's new picks are held back, as on a big part or a slow line.
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/drawing/evaluate", async (route) => {
    await held;
    await route.continue();
  });
  const recomposed = page.waitForResponse((r) => /\/sheet(\?|$)/.test(r.url()));
  await cell(page, "part_number").click();
  await editor.fill("LB-1042");
  await editor.press("Enter");
  await cell(page, "description").click();
  await editor.pressSequentially("Drill jig ");
  await recomposed;
  await expect(page.getByTestId("drawing-composing")).toHaveCount(0);
  await expect(page.getByTestId("drawing-sheet")).toBeVisible();
  await expect(editor).toBeFocused();

  // The new sheet is swapped in under the open editor, which goes on.
  release();
  await expect
    .poll(async () => (await blockText(page)).join(" "), { timeout: 30_000 })
    .toContain("LB-1042");
  await expect(editor).toBeFocused();
  await page.keyboard.type("bracket");
  await expect(editor).toHaveValue("Drill jig bracket");
  await editor.press("Enter");
  await expect
    .poll(async () => (await blockText(page)).join(" "), { timeout: 30_000 })
    .toContain("Drill jig bracket");
  expect((await blockText(page)).join(" ")).toContain("LB-1042");
  await expect(page.getByTestId("drawing-action-error")).toHaveCount(0);
});

test("a view dragged while the sheet is saving waits for the change", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const { token } = await seedSession(page);
  // Where the server last put the isometric view.
  let anchor: { x_mm: number; y_mm: number } | undefined;
  page.on("response", async (response) => {
    if (!/\/sheet(\?|$)/.test(response.url()) || !response.ok()) return;
    const { views } = (await response.json()) as {
      views: { projection: string; anchor: typeof anchor }[];
    };
    anchor = views.find((v) => v.projection === "iso")?.anchor;
  });
  await layOutPlate(page, token);
  const row = (name: string) =>
    page.locator(`[data-testid="drawing-view-row"][data-view="${name}"]`);
  const iso = view(page, "iso");

  /** Make a change, and drag the isometric view 40 px left before it is saved. */
  const dragDuring = async (change: () => Promise<unknown>, refuse = false) => {
    let release = () => undefined as void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let sent = 0;
    const sheets = "**/api/v1/drawings/*/sheets/*";
    await page.route(sheets, async (route) => {
      if (route.request().method() === "PATCH") {
        sent += 1;
        const first = sent === 1;
        await held;
        if (first && refuse) {
          const json = {
            error: { code: "refused", message: "Not this scale" },
          };
          await route.fulfill({ status: 422, json });
          return;
        }
      }
      await route.continue();
    });
    const from = anchor!;
    await change();
    await expect.poll(() => sent).toBe(1);
    const plate = iso.getByTestId("drawing-view-drag");
    await expect(plate).toHaveAttribute("aria-busy", "true");
    const { perPx } = await plateMm(page, "iso");
    const box = (await plate.boundingBox())!;
    const at = { x: box.x + 3, y: box.y + box.height - 3 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x - 40, at.y, { steps: 6 });
    await page.mouse.up();
    // It stays where it was put, and nothing about it is sent yet.
    await expect(iso).toHaveAttribute("data-dragging", "true");
    expect(sent).toBe(1);
    release();
    await expect(iso).toHaveAttribute("data-dragging", "false", {
      timeout: 30_000,
    });
    await quiet(page);
    await page.unroute(sheets);
    return { from, to: anchor!, dragged: 40 * perPx, sent };
  };

  // A new scale moves the view itself: the drop was measured where it no longer
  // is, so the view goes to its new place and nothing is saved.
  const moved = await dragDuring(() =>
    row("iso").getByTestId("view-scale").selectOption("1:2"),
  );
  expect(moved.to).not.toEqual(moved.from);
  expect(moved.sent).toBe(1);
  await expect(page.getByTestId("drawing-action-error")).toHaveCount(0);
  await expect(iso).toHaveAttribute("data-placed", "false");

  // Another view's alignment leaves it where it was: the drop is saved after.
  const placed = await dragDuring(() =>
    row("right").getByTestId("view-aligned").click(),
  );
  expect(placed.sent).toBe(2);
  expect(placed.to.x_mm).toBeCloseTo(placed.from.x_mm - placed.dragged, 0);
  expect(placed.to.y_mm).toBeCloseTo(placed.from.y_mm, 0);
  await expect(iso).toHaveAttribute("data-placed", "true");
  await expect(page.getByTestId("drawing-action-error")).toHaveCount(0);

  // A change that is refused moves nothing: the drop is saved, and the message
  // about the refused change is still there to read.
  const refused = await dragDuring(
    () => row("iso").getByTestId("view-scale").selectOption("1:5"),
    true,
  );
  expect(refused.sent).toBe(2);
  expect(refused.to.x_mm).toBeCloseTo(refused.from.x_mm - refused.dragged, 0);
  await expect(page.getByTestId("drawing-action-error")).toContainText(
    "Not this scale",
  );
});

test("a sheet left while its view's drop waits does not hold up a PDF", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const { token } = await seedSession(page);
  const part = await layOutPlate(page, token);
  await page.getByTestId("sheet-tab-add").click();
  await expect(page.getByTestId("drawing-setup-hint")).toBeVisible();
  await page.getByTestId("drawing-part-select").selectOption(part.id);
  await page.getByTestId("drawing-autolayout").click();
  const sheet = page.getByTestId("drawing-sheet");
  await expect(sheet).toBeVisible({ timeout: 30_000 });
  await quiet(page);
  await page.getByTestId("sheet-tab-0").click();
  await expect(sheet).toBeVisible();
  await quiet(page);

  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let sent = 0;
  await page.route("**/api/v1/drawings/*/sheets/*", async (route) => {
    if (route.request().method() === "PATCH") {
      sent += 1;
      await held;
    }
    await route.continue();
  });
  await page
    .locator('[data-testid="drawing-view-row"][data-view="iso"]')
    .getByTestId("view-scale")
    .selectOption("1:2");
  await expect.poll(() => sent).toBe(1);
  const iso = view(page, "iso");
  const box = (await iso.getByTestId("drawing-view-drag").boundingBox())!;
  const at = { x: box.x + 3, y: box.y + box.height - 3 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x - 40, at.y, { steps: 6 });
  await page.mouse.up();
  await expect(iso).toHaveAttribute("data-dragging", "true");

  await page.getByTestId("sheet-tab-1").click();
  await expect(page.getByTestId("sheet-tab-1")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(iso).toHaveAttribute("data-dragging", "false");
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  const download = page.waitForEvent("download", { timeout: 30_000 });
  await page.keyboard.press("p");
  release();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
});
