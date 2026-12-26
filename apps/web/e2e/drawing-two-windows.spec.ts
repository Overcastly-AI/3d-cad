/**
 * TWO WINDOWS ON ONE DRAWING. A note edited, moved or deleted, a view dragged
 * and a dimension dragged in one window never replace what the other window did
 * to the same thing without a click by a user who was told. A change to another
 * part of it is no conflict, and both stay.
 */
import { dim, layOutPlate, sideEdge } from "./drawingBench";
import { expect, type Locator, type Page, test } from "./fixtures";
import { api } from "./otherWindow";
import { seedSession, seedStoredSession } from "./support";

const SLOW = { timeout: 30_000 };
const CHANGED = "changed in another window";

const note = (page: Page) => page.getByTestId("note-grab");
const error = (page: Page) => page.getByTestId("drawing-action-error");
const plate = (page: Page) =>
  page
    .locator('[data-testid="drawing-view"][data-view="iso"]')
    .getByTestId("drawing-view-drag");

async function drag(
  page: Page,
  thing: Locator,
  by: { x: number; y: number },
  /** Where in it to press; its middle unless said. */
  corner = false,
) {
  await page.waitForLoadState("networkidle");
  const box = await thing.boundingBox();
  if (box === null) throw new Error("nothing to drag");
  const at = corner
    ? { x: box.x + 12, y: box.y + box.height - 12 }
    : { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + by.x, at.y + by.y, { steps: 6 });
  await page.mouse.up();
}

async function type(page: Page, text: string) {
  await note(page).dblclick();
  const editor = page.getByTestId("note-editor");
  await expect(editor).toBeFocused();
  await editor.fill(text);
  await editor.press("Enter");
}

test("two windows keep each other's notes, views and dimensions", async ({
  page: mine,
}) => {
  test.setTimeout(240_000);
  const { token, user } = await seedSession(mine);
  await layOutPlate(mine, token);
  await (await sideEdge(mine, "left")).click();
  await mine.getByTestId("dimension-type-linear").click();
  await mine.keyboard.press("Enter");
  await expect(dim(mine, "60")).toHaveCount(1, SLOW);
  await mine.getByTestId("note-input").fill("DEBURR");
  await mine.getByTestId("note-add").click();
  await expect(note(mine)).toHaveCount(1, SLOW);
  await mine.waitForLoadState("networkidle");

  const id = new URL(mine.url()).pathname.split("/").pop()!;
  const { get } = api(mine, token, `/drawings/${id}`);
  const sheet = async () => (await get()).sheets[0];
  const stored = async () => (await sheet()).annotations[0]?.annotation;
  const text = async () => (await stored())?.text;
  const at = async () => (await stored())?.position;
  const iso = async () =>
    (await sheet()).views.find(
      (view: { projection: string }) => view.projection === "iso",
    ).position;
  const placed = async () => (await sheet()).dimensions[0].dimension.placement;

  const theirs = await mine.context().newPage();
  await seedStoredSession(theirs, token, user);
  await theirs.goto(mine.url());
  await expect(note(theirs)).toHaveCount(1, SLOW);
  /** Done over there, and stored. */
  const there = async (
    value: () => Promise<unknown>,
    act: () => Promise<void>,
  ) => {
    const before = JSON.stringify(await value());
    await act();
    await expect
      .poll(async () => JSON.stringify(await value()), SLOW)
      .not.toBe(before);
    await expect(error(theirs)).toHaveCount(0);
    return value();
  };

  /** What they did is on this window's sheet, where they see it. */
  const sameOnBoth = async (thing: (page: Page) => Locator) => {
    const spot = async (page: Page) => {
      const box = await thing(page).boundingBox();
      return box && [Math.round(box.x), Math.round(box.y)];
    };
    await expect
      .poll(async () => {
        const [here, over] = [await spot(mine), await spot(theirs)];
        return here !== null && String(here) === String(over);
      }, SLOW)
      .toBe(true);
    await mine.waitForLoadState("networkidle");
  };

  // They moved it and this window changed its text: both stay.
  const moved = await there(at, () =>
    drag(theirs, note(theirs), { x: 60, y: 20 }),
  );
  await type(mine, "BREAK EDGES");
  await expect.poll(text, SLOW).toBe("BREAK EDGES");
  expect(await at()).toEqual(moved);
  await expect(error(mine)).toHaveCount(0);

  // Both changed the text, also when this window has read theirs under the open
  // editor: told, theirs stays, and this text waits in the editor.
  const editor = mine.getByTestId("note-editor");
  for (const reads of [false, true]) {
    const words = reads ? "SECOND" : "FIRST";
    await theirs.reload();
    await expect(note(theirs)).toHaveCount(1, SLOW);
    await mine.waitForLoadState("networkidle");
    await note(mine).dblclick();
    await expect(editor).toBeFocused();
    await there(text, () => type(theirs, `THEIR ${words}`));
    if (reads) {
      await mine.evaluate(() =>
        window.dispatchEvent(new Event("visibilitychange")),
      );
      await expect(mine.getByTestId("drawing-note")).toHaveText(
        `THEIR ${words}`,
        SLOW,
      );
    }
    await editor.fill(`MY ${words}`);
    await editor.press("Enter");
    await expect(error(mine)).toContainText(
      `${CHANGED} and now says "THEIR ${words}"`,
      SLOW,
    );
    await expect(editor).toHaveValue(`MY ${words}`);
    await expect(editor).toBeFocused();
    await expect(mine.getByTestId("drawing-note")).toHaveText(
      `THEIR ${words}`,
      SLOW,
    );
    expect(await text()).toBe(`THEIR ${words}`);
    // Told and shown, Enter is a click by somebody who knows.
    await editor.press("Enter");
    await expect.poll(text, SLOW).toBe(`MY ${words}`);
    await expect(error(mine)).toHaveCount(0);
    await expect(editor).toHaveCount(0);
  }

  // Both moved it.
  await theirs.reload();
  await expect(note(theirs)).toHaveCount(1, SLOW);
  await mine.waitForLoadState("networkidle");
  const put = await there(at, () =>
    drag(theirs, note(theirs), { x: 40, y: 0 }),
  );
  await drag(mine, note(mine), { x: 0, y: 50 });
  await expect(error(mine)).toContainText(CHANGED, SLOW);
  expect(await at()).toEqual(put);

  // They changed what this window deletes.
  await mine.waitForLoadState("networkidle");
  await there(text, () => type(theirs, "KEEP THIS"));
  await mine.getByTestId("note-delete").click();
  await expect(error(mine)).toContainText(CHANGED, SLOW);
  expect(await text()).toBe("KEEP THIS");

  // Both dragged the same view, then the same dimension.
  await mine.waitForLoadState("networkidle");
  const view = await there(iso, () =>
    drag(theirs, plate(theirs), { x: -30, y: 0 }, true),
  );
  await drag(mine, plate(mine), { x: 0, y: 30 }, true);
  await expect(error(mine)).toContainText(CHANGED, SLOW);
  expect(await iso()).toEqual(view);
  await sameOnBoth(plate);
  await drag(mine, plate(mine), { x: 0, y: 30 }, true);
  await expect.poll(iso, SLOW).not.toEqual(view);
  await expect(error(mine)).toHaveCount(0);

  await mine.waitForLoadState("networkidle");
  await theirs.reload();
  const grab = (page: Page) => page.getByTestId("dimension-grab");
  await expect(grab(theirs)).toHaveCount(1, SLOW);
  const place = await there(placed, () =>
    drag(theirs, grab(theirs), { x: -14, y: 0 }),
  );
  await drag(mine, grab(mine), { x: -24, y: 0 });
  await expect(error(mine)).toContainText(CHANGED, SLOW);
  expect(await placed()).toEqual(place);
  // Put down here where they have it, and free to be dragged from there.
  await sameOnBoth(grab);
  await drag(mine, grab(mine), { x: -24, y: 0 });
  await expect.poll(placed, SLOW).not.toEqual(place);
  await expect(error(mine)).toHaveCount(0);

  // Told, this window deletes the note all the same.
  await mine.waitForLoadState("networkidle");
  await mine.getByTestId("note-delete").click();
  await expect.poll(async () => (await stored()) ?? null, SLOW).toBeNull();
  await expect(note(mine)).toHaveCount(0, SLOW);
});
