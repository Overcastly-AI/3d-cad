import { readFile } from "node:fs/promises";

import { expect, type Page, test } from "./fixtures";
import { clickExport } from "./header";

import { centreMm, layOutPlate } from "./drawingBench";
import { menuAt, middleOf, rightClick } from "./menuFlow";
import { api } from "./otherWindow";
import { quiet } from "./quiet";
import { SCREENSHOT_DIR, seedSession } from "./support";

/**
 * A note's text is edited where it stands and the note is dragged or moved; each
 * is one undo step, and every export prints what the sheet shows (DRAW-NOTE-EDIT).
 */

const printed = (page: Page) => page.getByTestId("drawing-note");
const grab = (page: Page) => page.getByTestId("note-grab");
const editor = (page: Page) => page.getByTestId("note-editor");
const undo = (page: Page) => page.getByTestId("undo-button");

const place = async (page: Page) => ({
  x: Number(await printed(page).getAttribute("x")),
  y: Number(await printed(page).getAttribute("y")),
});

async function withNote(page: Page) {
  const { token } = await seedSession(page);
  await layOutPlate(page, token);
  await page.getByTestId("note-input").fill("DEBURR");
  await page.getByTestId("note-add").click();
  await expect(grab(page)).toHaveCount(1, { timeout: 30_000 });
  await quiet(page);
  return token;
}

/** The edits have been saved and the sheet drawn again. */
const settled = (page: Page) => quiet(page);

test("a double-click edits the text, Esc leaves it, and one undo takes it back", async ({
  page,
}) => {
  await withNote(page);
  await grab(page).dblclick();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveValue("DEBURR");
  await page.keyboard.type("BREAK ALL EDGES");
  await page.screenshot({ path: `${SCREENSHOT_DIR}/drawing-note-edit.png` });
  await page.keyboard.press("Escape");
  await expect(editor(page)).toHaveCount(0);
  await expect(printed(page)).toHaveText("DEBURR");

  // An empty note is not saved either.
  await grab(page).dblclick();
  await editor(page).fill("  ");
  await page.keyboard.press("Enter");
  await expect(printed(page)).toHaveText("DEBURR");

  await grab(page).dblclick();
  await editor(page).fill("BREAK ALL EDGES");
  await page.keyboard.press("Enter");
  await expect(printed(page)).toHaveText("BREAK ALL EDGES");
  await expect(page.getByTestId("note-row-text")).toHaveText("BREAK ALL EDGES");
  await settled(page);
  await undo(page).click();
  await expect(printed(page)).toHaveText("DEBURR", { timeout: 30_000 });
  await expect(page.getByTestId("note-row")).toHaveCount(1);
});

test("a dragged note stays where it is dropped; one undo takes it back", async ({
  page,
}) => {
  await withNote(page);
  const before = await place(page);
  const { perPx } = await centreMm(printed(page));
  const at = await middleOf(grab(page));
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 90, at.y + 40, { steps: 6 });
  await page.mouse.up();
  const moved = await place(page);
  expect(moved.x).toBeCloseTo(before.x + 90 * perPx, 0);
  expect(moved.y).toBeCloseTo(before.y + 40 * perPx, 0);
  await settled(page);
  expect(await place(page)).toEqual(moved);
  await page.reload();
  await expect(printed(page)).toHaveCount(1, { timeout: 30_000 });
  expect(await place(page)).toEqual(moved);
  await undo(page).click();
  await expect.poll(() => place(page), { timeout: 30_000 }).toEqual(before);
});

test("its menu edits and moves it, by mouse and by keyboard", async ({
  page,
}) => {
  await withNote(page);
  const before = await place(page);
  const { menu, heading } = menuAt(page, "note-context-menu");
  await rightClick(page, await middleOf(grab(page)));
  await expect(heading).toContainText("DEBURR");
  await page.getByTestId("ctx-edit").click();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press("Escape");

  // Move, then Esc: it is where it was.
  await rightClick(page, await middleOf(grab(page)));
  await page.getByTestId("ctx-move").click();
  await expect(menu).toHaveCount(0);
  await expect(page.getByTestId("note-move-hint")).toBeVisible();
  const at = await middleOf(printed(page));
  await page.mouse.move(at.x + 120, at.y + 60, { steps: 4 });
  await expect.poll(async () => (await place(page)).x).not.toBe(before.x);
  await page.keyboard.press("Escape");
  expect(await place(page)).toEqual(before);

  // Move, then a click: it is there.
  await rightClick(page, await middleOf(grab(page)));
  await page.getByTestId("ctx-move").click();
  await page.mouse.click(at.x + 120, at.y + 60);
  await expect(page.getByTestId("note-move-hint")).toHaveCount(0);
  const middle = await middleOf(printed(page));
  expect(Math.abs(middle.x - at.x - 120)).toBeLessThan(6);
  await settled(page);

  // The arrow keys pick it up, Enter puts it down: one step.
  const from = await place(page);
  await grab(page).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("note-move-hint")).toHaveCount(0);
  await expect(editor(page)).toHaveCount(0);
  expect(await place(page)).toEqual({ x: from.x + 1, y: from.y + 5 });
  await settled(page);
  await undo(page).click();
  await expect.poll(() => place(page), { timeout: 30_000 }).toEqual(from);
});

test("SVG, PDF and DXF print the edited text where the note was put", async ({
  page,
}) => {
  const token = await withNote(page);
  await grab(page).dblclick();
  await editor(page).fill("BREAK ALL EDGES");
  await page.keyboard.press("Enter");
  // Straight after: the two are saved in turn, and neither undoes the other.
  const at = await middleOf(grab(page));
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 90, at.y + 40, { steps: 6 });
  await page.mouse.up();
  const { x, y } = await place(page);
  await settled(page);
  await expect(printed(page)).toHaveText("BREAK ALL EDGES");
  expect(await place(page)).toEqual({ x, y });

  const id = page.url().split("/").pop() ?? "";
  const issued = async (format: string) => {
    const file = await page.request.post(
      `/api/v1/drawings/${id}/export?format=${format}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(file.ok()).toBe(true);
    return (await file.body()).toString("latin1");
  };
  const height = Number(
    (await page.getByTestId("drawing-sheet").getAttribute("viewBox"))
      ?.split(" ")
      .pop(),
  );

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    clickExport(page, "svg"),
  ]);
  const own = await readFile((await download.path())!, "utf8");
  expect(own).not.toContain("note-grab");
  for (const svg of [own, await issued("svg")]) {
    const tag = /<text[^>]*>BREAK ALL EDGES</.exec(svg)?.[0] ?? "";
    expect(Number(/ x="([^"]+)"/.exec(tag)?.[1])).toBeCloseTo(x, 1);
    expect(Number(/ y="([^"]+)"/.exec(tag)?.[1])).toBeCloseTo(y, 1);
  }

  // DXF: millimeters, y up.
  const dxf = (await issued("dxf")).split(/\r?\n/).map((line) => line.trim());
  const line = dxf.indexOf("BREAK ALL EDGES");
  expect(line).toBeGreaterThan(0);
  // Group codes and values alternate; the insertion point comes before the text.
  const code = (group: string) => {
    let i = line - 1;
    while (i > 0 && dxf[i] !== group) i -= 2;
    return Number(dxf[i + 1]);
  };
  expect(code("10")).toBeCloseTo(x, 0);
  expect(code("20")).toBeCloseTo(height - y, 0);

  expect(await issued("pdf")).toContain("BREAK ALL EDGES");
});

test("a pasted or oddly stored note can still be clicked, moved and edited", async ({
  page,
}) => {
  const token = await withNote(page);
  await grab(page).dblclick();
  await editor(page).fill("BREAK\nEDGES");
  await page.keyboard.press("Enter");
  await expect(printed(page)).toHaveText("BREAK EDGES");
  await settled(page);
  await expect(grab(page)).toHaveCount(1);

  // As stored before, or by a script: two lines, a loose accent, a zero-width space.
  const { get, send } = api(
    page,
    token,
    `/drawings/${page.url().split("/").pop()}`,
  );
  const drawn = await get();
  await send("PATCH", `/annotations/${drawn.sheets[0].annotations[0].id}`, {
    expected_version: drawn.doc_version,
    text: "CAFE\u0301\nTA\u200bBLE",
  });
  await page.reload();
  await expect(printed(page)).toHaveText("CAF\u00c9 TABLE", {
    timeout: 30_000,
  });
  await settled(page);
  const before = await place(page);
  const at = await middleOf(grab(page));
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 60, at.y + 30, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await place(page)).x).not.toBe(before.x);
  await settled(page);
  await rightClick(page, await middleOf(grab(page)));
  await expect(page.getByTestId("note-context-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByTestId("note-edit").click();
  await editor(page).fill("DEBURR");
  await page.keyboard.press("Enter");
  await expect(printed(page)).toHaveText("DEBURR");
});
