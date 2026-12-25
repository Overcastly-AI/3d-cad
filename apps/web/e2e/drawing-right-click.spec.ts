import { expect, type Page, test } from "./fixtures";

import {
  cell,
  centreMm,
  cutThrough,
  dim,
  labels,
  layOutPlate,
  sideEdge,
} from "./drawingBench";
import {
  hold,
  menuAt,
  middleOf,
  type Point,
  rightClick,
  shoot,
} from "./menuFlow";
import { seedSession } from "./support";

/**
 * Right-click menus on a drawing (right-click.md, slice R4): the heading names
 * the dimension, view, note or cell, and what the menu changes is that one.
 */

test.use({
  deviceScaleFactor: process.env["UPDATE_SCREENSHOTS"] === undefined ? 1 : 2,
});

const dimension = (page: Page) => menuAt(page, "dimension-context-menu");
const view = (page: Page) => menuAt(page, "view-context-menu");
const note = (page: Page) => menuAt(page, "note-context-menu");
const sheet = (page: Page) => menuAt(page, "sheet-context-menu");

const grab = (page: Page, id: string) =>
  page.locator(`[data-testid="dimension-grab"][data-dimension-id="${id}"]`);
const viewOf = (page: Page, projection: string) =>
  page.locator(`[data-testid="drawing-view"][data-view="${projection}"]`);
const printed = (page: Page, text: string) =>
  page.getByTestId("drawing-note").filter({ hasText: text });

async function open(page: Page) {
  const { token } = await seedSession(page);
  await layOutPlate(page, token);
  await expect(viewOf(page, "top")).toHaveCount(1);
}

/** The plate's 100 mm width and the 60 mm height of its left side: their ids. */
async function twoDimensions(page: Page) {
  await (await sideEdge(page, "left")).click();
  await page.getByTestId("dimension-type-start_edge_to_edge").click();
  await (await sideEdge(page, "right")).click();
  await page.getByTestId("dimension-type-edge_to_edge").click();
  await page.keyboard.press("Enter");
  await expect(dim(page, "100")).toHaveCount(1, { timeout: 30_000 });
  await (await sideEdge(page, "left")).click();
  await page.getByTestId("dimension-type-linear").click();
  await page.keyboard.press("Enter");
  await expect(dim(page, "60")).toHaveCount(1, { timeout: 30_000 });
  await expect(page.getByTestId("dimension-ghost")).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  const idOf = async (value: string) =>
    (await dim(page, value).getAttribute("data-dimension-id")) as string;
  return { width: await idOf("100"), height: await idOf("60") };
}

/** Blank paper: the corner inside the border farthest from the views. */
async function blank(page: Page): Promise<Point> {
  const box = await page.getByTestId("drawing-sheet").boundingBox();
  if (box === null) throw new Error("no sheet");
  return { x: box.x + box.width * 0.5, y: box.y + box.height * 0.955 };
}

async function addNote(page: Page, text: string) {
  await page.getByTestId("note-input").fill(text);
  await page.getByTestId("note-add").click();
  await expect(printed(page, text)).toHaveCount(1, { timeout: 30_000 });
}

/** Undo by the key, from the paper. */
async function undo(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("Control+z");
}

test("a dimension: Delete takes the one named, one undo restores it", async ({
  page,
}) => {
  await open(page);
  const { width, height } = await twoDimensions(page);
  // The other one's properties are open; the menu is about this one all the same.
  await grab(page, height).click();
  await expect(page.getByTestId("dimension-properties")).toBeVisible();

  await rightClick(page, await middleOf(grab(page, width)));
  const { menu, heading } = dimension(page);
  await expect(heading).toContainText("100");
  // The right button picked nothing up.
  await expect(page.getByTestId("dimension-ghost")).toHaveCount(0);
  await shoot(page, "drawing-dimension");

  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(dim(page, "100")).toHaveCount(1);

  await rightClick(page, await middleOf(grab(page, width)));
  await page.getByTestId("ctx-delete").click();
  await expect(dim(page, "100")).toHaveCount(0, { timeout: 30_000 });
  await expect(dim(page, "60")).toHaveCount(1);
  await undo(page);
  await expect(dim(page, "100")).toHaveCount(1, { timeout: 30_000 });
  await expect(dim(page, "60")).toHaveCount(1);
});

test("a tolerance chosen on the menu goes on that dimension", async ({
  page,
}) => {
  await open(page);
  const { width } = await twoDimensions(page);
  await rightClick(page, await middleOf(grab(page, width)));
  await page.getByTestId("ctx-tolerance").click();
  await page.getByTestId("ctx-tolerance-reference").click();
  await expect(dim(page, "(100)")).toHaveCount(1, { timeout: 30_000 });
  await expect(dim(page, "60")).toHaveCount(1);
  await page.waitForLoadState("networkidle");

  // One that needs a value opens the properties, with that kind chosen.
  await rightClick(page, await middleOf(grab(page, width)));
  await page.getByTestId("ctx-tolerance").click();
  await page.getByTestId("ctx-tolerance-symmetric").click();
  await expect(page.getByTestId("dimension-tolerance-type")).toHaveValue(
    "symmetric",
  );
});

test("a finger held on a dimension opens its menu and moves nothing", async ({
  page,
}) => {
  await open(page);
  const { width } = await twoDimensions(page);
  const before = await centreMm(grab(page, width));
  let writes = 0;
  page.on("request", (request) => {
    if (request.method() !== "GET" && request.url().includes("/dimensions")) {
      writes += 1;
    }
  });
  await hold(page, await middleOf(grab(page, width)), 700);
  const { menu, heading } = dimension(page);
  await expect(heading).toContainText("100");
  await expect(page.getByTestId("dimension-ghost")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  const after = await centreMm(grab(page, width));
  expect(after.x).toBeCloseTo(before.x, 1);
  expect(after.y).toBeCloseTo(before.y, 1);
  expect(writes).toBe(0);
});

test("a view: its scale changes alone, one undo restores it", async ({
  page,
}) => {
  await open(page);
  const at = await middleOf(viewOf(page, "iso"));
  await rightClick(page, at);
  const { heading } = view(page);
  await expect(heading).toContainText("Isometric");
  await shoot(page, "drawing-view");
  const scale = (projection: string) =>
    page
      .locator(`[data-testid="drawing-view-row"][data-view="${projection}"]`)
      .getByRole("combobox")
      .inputValue();
  const [iso, front] = [await scale("iso"), await scale("front")];
  await page.getByTestId("ctx-view-scale").click();
  await page.getByTestId("ctx-view-scale-1:5").click();
  await expect.poll(() => scale("iso")).toBe("1:5");
  expect(await scale("front")).toBe(front);
  await undo(page);
  await expect.poll(() => scale("iso"), { timeout: 30_000 }).toBe(iso);
});

test("a finger held on a view opens its menu and does not move it", async ({
  page,
}) => {
  await open(page);
  let writes = 0;
  page.on("request", (request) => {
    if (request.method() === "PATCH") writes += 1;
  });
  await hold(page, await middleOf(viewOf(page, "iso")), 700);
  await expect(view(page).heading).toContainText("Isometric");
  await page.keyboard.press("Escape");
  await expect(view(page).menu).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(writes).toBe(0);
});

test("a section: Delete takes the one named with its cutting line", async ({
  page,
}) => {
  await open(page);
  await cutThrough(page, "lower");
  await expect.poll(() => labels(page), { timeout: 30_000 }).toHaveLength(1);
  await cutThrough(page, "upper");
  await expect.poll(() => labels(page), { timeout: 30_000 }).toHaveLength(2);
  await page.waitForLoadState("networkidle");
  const both = await labels(page);
  const second = page.getByTestId("drawing-view-row").last();
  await second.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await second.click({ button: "right", position: { x: 6, y: 6 } });
  const heading = (await view(page).heading.textContent()) ?? "";
  const named = both.find((label) =>
    heading.toUpperCase().includes(label.toUpperCase()),
  );
  expect(named).toBeDefined();
  await page.getByTestId("ctx-delete").click();
  await expect
    .poll(() => labels(page), { timeout: 30_000 })
    .toEqual(both.filter((label) => label !== named));
  await undo(page);
  await expect.poll(() => labels(page), { timeout: 30_000 }).toEqual(both);
});

test("a note: Delete takes the one named, on the sheet and in the list", async ({
  page,
}) => {
  await open(page);
  await addNote(page, "BREAK SHARP EDGES");
  await addNote(page, "ANODIZE CLEAR");
  await rightClick(page, await middleOf(printed(page, "BREAK SHARP EDGES")));
  const { heading } = note(page);
  await expect(heading).toContainText("BREAK SHARP EDGES");
  await shoot(page, "drawing-note");
  await page.getByTestId("ctx-delete").click();
  await expect(printed(page, "BREAK SHARP EDGES")).toHaveCount(0, {
    timeout: 30_000,
  });
  await expect(printed(page, "ANODIZE CLEAR")).toHaveCount(1);
  await undo(page);
  await expect(printed(page, "BREAK SHARP EDGES")).toHaveCount(1, {
    timeout: 30_000,
  });

  // Scrolled to first: a list that scrolls closes the menu over it.
  const second = page
    .getByTestId("note-row")
    .filter({ hasText: "ANODIZE CLEAR" });
  await second.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await second.click({ button: "right" });
  await expect(heading).toContainText("ANODIZE CLEAR");
});

test("a cell of the title block opens for editing from its menu", async ({
  page,
}) => {
  await open(page);
  const { heading } = menuAt(page, "cell-context-menu");
  // The short title block is one cell until it is filled in.
  await rightClick(page, await middleOf(cell(page, "short_title_block")));
  await expect(heading).toHaveText("Title block");
  await page.getByTestId("ctx-edit-cell").click();
  await expect(page.getByTestId("sheet-cell-editor")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(cell(page, "author")).toHaveCount(1, { timeout: 30_000 });
  await rightClick(page, await middleOf(cell(page, "author")));
  await expect(heading).toContainText("Drawn by");
  await shoot(page, "drawing-cell");
  await page.getByTestId("ctx-edit-cell").click();
  await expect(page.getByTestId("sheet-cell-editor")).toBeFocused();
});

test("a revision: Delete takes the row named, one undo restores it", async ({
  page,
}) => {
  await open(page);
  const rows = page.getByTestId("revision-row");
  for (const [i, text] of ["first", "second"].entries()) {
    await page.getByTestId("revision-description").fill(text);
    await page.getByTestId("revision-add").click();
    await expect(rows).toHaveCount(i + 1);
    await expect(cell(page, `revision:${i}:description`)).toHaveCount(1, {
      timeout: 30_000,
    });
  }
  await page.waitForLoadState("networkidle");
  await rightClick(page, await middleOf(cell(page, "revision:0:description")));
  const { heading } = menuAt(page, "cell-context-menu");
  await expect(heading).toContainText("Revision A");
  await shoot(page, "drawing-revision");
  await page.getByTestId("ctx-delete").click();
  await expect(rows).toHaveText([/second/], { timeout: 30_000 });
  await undo(page);
  await expect(rows).toHaveText([/first/, /second/], { timeout: 30_000 });
});

test("the empty sheet: a note goes where it was asked for", async ({
  page,
}) => {
  await open(page);
  const at = await blank(page);
  await rightClick(page, at);
  const { rows } = sheet(page);
  await expect(rows.first()).toHaveText(/Add a note/);
  await expect(page.getByTestId("ctx-delete")).toHaveCount(0);
  await shoot(page, "drawing-empty-sheet");
  await page.getByTestId("ctx-add-note").click();
  await expect(page.getByTestId("note-input")).toBeFocused();
  await expect(page.getByTestId("note-place-hint")).toBeVisible();
  await page.keyboard.type("SEE NOTE 4");
  await page.keyboard.press("Enter");
  const text = printed(page, "SEE NOTE 4");
  await expect(text).toHaveCount(1, { timeout: 30_000 });
  const box = await text.boundingBox();
  expect(Math.abs((box?.x ?? 0) - at.x)).toBeLessThan(6);
  await expect(page.getByTestId("note-place-hint")).toHaveCount(0);
});

test("with a command open the menu ends it, and the closing press places nothing", async ({
  page,
}) => {
  await open(page);
  await page.getByTestId("drawing-section-tool").click();
  await expect(page.getByTestId("section-line-tool")).toBeVisible();
  const at = await middleOf(viewOf(page, "top"));
  await rightClick(page, at);
  const { menu, heading } = sheet(page);
  await expect(heading).toContainText("Section view");
  await page.mouse.click(at.x + 20, at.y - 60);
  await expect(menu).toHaveCount(0);
  await expect(page.getByTestId("section-line-tool")).toHaveAttribute(
    "data-stage",
    "start",
  );
  await rightClick(page, at);
  await page.getByTestId("ctx-command-cancel").click();
  await expect(page.getByTestId("section-line-tool")).toHaveCount(0);

  // A dimension on its way: Place puts it down.
  await (await sideEdge(page, "left")).click();
  await page.getByTestId("dimension-type-linear").click();
  await expect(page.getByTestId("dimension-ghost")).toHaveCount(1);
  const from = await middleOf(viewOf(page, "top"));
  await rightClick(page, from);
  await expect(heading).toContainText("Dimension");
  await shoot(page, "drawing-command-open");
  await page.getByTestId("ctx-command-ok").click();
  await expect(dim(page, "60")).toHaveCount(1, { timeout: 30_000 });
});

test("Shift+F10 is about the dimension in focus, or else the sheet", async ({
  page,
}) => {
  await open(page);
  const { width } = await twoDimensions(page);
  await page.keyboard.press("Escape");
  await grab(page, width).focus();
  await page.keyboard.press("Shift+F10");
  await expect(dimension(page).heading).toContainText("100");
  await page.keyboard.press("Escape");
  await grab(page, width).blur();
  await page.keyboard.press("Shift+F10");
  await expect(sheet(page).menu).toBeVisible();
});
