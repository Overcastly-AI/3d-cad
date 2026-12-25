/**
 * A MENU'S EDIT NEVER REPLACES A CHANGE THE USER WAS NOT SHOWN.
 *
 * The part tree's, the assembly's and the drawing's one-click edits, beside
 * another window that writes through the API. A change to the same thing: told,
 * nothing written, and the second try goes through. A change to anything else,
 * or a lost reply: no word about it.
 */
import { setupTwoInstances, waitForSolved } from "./assemblyFlow";
import { cell, dim, layOutPlate, sideEdge } from "./drawingBench";
import { expect, type Page, test } from "./fixtures";
import { api, loseOneReply } from "./otherWindow";
import { showFeature } from "./partBrowser";
import { seedCube } from "./partSeed";
import { createPartViaApi, seedSession, seedStoredSession } from "./support";

const SLOW = { timeout: 30_000 };
const CHANGED = "changed in another window";

test("the part tree's edits beside another window", async ({ page }) => {
  test.setTimeout(240_000);
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Cube");
  await seedCube(page, token, part.id);
  const { get, send } = api(page, token, `/parts/${part.id}`);
  await page.goto(`/parts/${part.id}`);
  const solved = () =>
    expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 60_000,
    });
  await solved();
  const row = page.getByTestId("feature-select-1");
  const error = page.getByTestId("tree-action-error");
  const menu = async (id: string) => {
    await row.click({ button: "right" });
    await page.getByTestId(id).click();
  };
  const extrude = async () => (await get("/features")).features[1];
  const theirs = async (change: object) =>
    send("PATCH", `/features/${(await extrude()).id}`, {
      expected_tree_version: (await get("/features")).tree_version,
      ...change,
    });
  const rename = async (name: string, before = async () => {}) => {
    await menu("tree-ctx-rename");
    const field = page.getByTestId("feature-rename-1");
    await expect(field).toBeVisible();
    await before();
    await field.fill(name);
    await field.press("Enter");
  };

  await rename("Mine", () => theirs({ name: "Theirs" }));
  await expect(error).toContainText(CHANGED, SLOW);
  await expect(row).toContainText("Theirs", SLOW);
  expect((await extrude()).name).toBe("Theirs");
  await rename("Mine");
  await expect(row).toContainText("Mine", SLOW);
  await expect(error).toHaveCount(0);

  // A lost reply is not a change.
  const patch = await loseOneReply(page, "**/features/*");
  await rename("Again");
  await expect(row).toContainText("Again", SLOW);
  // The name shows at once; the save follows it.
  await expect.poll(() => patch.lost, SLOW).toBe(1);
  await page.waitForLoadState("networkidle");
  expect((await extrude()).name).toBe("Again");
  await expect(error).toHaveCount(0);
  const suppress = await loseOneReply(page, "**/suppress");
  await menu("tree-ctx-suppress");
  await expect
    .poll(async () => (await extrude()).feature.suppressed, SLOW)
    .toBe(true);
  await expect(error).toHaveCount(0);
  expect(suppress.lost).toBe(1);
  await expect(row).toBeEnabled();
  await page.waitForLoadState("networkidle");
  await menu("tree-ctx-suppress");
  await expect
    .poll(async () => (await extrude()).feature.suppressed, SLOW)
    .toBe(false);
  await solved();

  // They moved the bar; this window's move of it does not undo theirs.
  const tree = await get("/features");
  await send("PUT", "/rollback", {
    expected_tree_version: tree.tree_version,
    rollback_feature_id: tree.features[0].id,
  });
  await (await showFeature(page, 0)).click({ button: "right" });
  await page.getByTestId("tree-ctx-roll-back").click();
  await page.waitForLoadState("networkidle");
  const bar = async () => (await get("/features")).rollback_feature_id;
  if ((await bar()) !== tree.features[0].id) {
    throw new Error("their move of the bar was replaced");
  }
  await (await showFeature(page, 0)).click({ button: "right" });
  await page.getByTestId("tree-ctx-roll-to-end").click();
  await expect.poll(bar, SLOW).toBeNull();
  await solved();

  // Asked about it as it was: a new size since then is not deleted unseen.
  await menu("tree-ctx-delete");
  const confirm = page.getByTestId("feature-delete-confirm-action");
  await expect(confirm).toBeVisible(SLOW);
  const { feature } = await extrude();
  await theirs({
    feature: { ...feature, params: { ...feature.params, distance_mm: 33 } },
  });
  await confirm.click();
  await expect(error).toContainText(CHANGED, SLOW);
  expect((await extrude()).feature.params.distance_mm).toBe(33);
  await page.waitForLoadState("networkidle");
  await menu("tree-ctx-delete");
  await confirm.click();
  await expect(page.getByTestId("feature-row")).toHaveCount(1, SLOW);
  await expect(error).toHaveCount(0);
});

test("a body's name beside another window", async ({ page }) => {
  test.setTimeout(120_000);
  const { token, user } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Cube");
  await seedCube(page, token, part.id);
  const { get } = api(page, token, `/parts/${part.id}`);
  const other = await page.context().newPage();
  await seedStoredSession(other, token, user);
  for (const window of [page, other]) {
    await window.goto(`/parts/${part.id}`);
    await expect(window.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 60_000,
    });
  }
  const field = async (window: Page) => {
    await window.getByTestId("body-select-0").click({ button: "right" });
    await window.getByTestId("body-ctx-rename").click();
    return window.getByTestId("body-rename-0");
  };
  const named = async () => (await get()).body_names?.[0]?.name;
  const mine = await field(page);
  const theirs = await field(other);
  await theirs.fill("Theirs");
  await theirs.press("Enter");
  await expect.poll(named, SLOW).toBe("Theirs");
  await mine.fill("Mine");
  await mine.press("Enter");
  await expect(page.getByTestId("body-rename-error")).toContainText(
    CHANGED,
    SLOW,
  );
  expect(await named()).toBe("Theirs");
  await expect(page.getByTestId("body-select-0")).toContainText("Theirs", SLOW);
  const again = await field(page);
  await again.fill("Mine");
  await again.press("Enter");
  await expect.poll(named, SLOW).toBe("Mine");
  await expect(page.getByTestId("body-rename-error")).toHaveCount(0);
});

test("a component's edits beside another window", async ({ page }) => {
  test.setTimeout(240_000);
  const { idA, idB, token, assemblyId } = await setupTwoInstances(page);
  const { get, send } = api(page, token, `/assemblies/${assemblyId}`);
  const stored = async (id: string) =>
    (await get()).instances.find((row: { id: string }) => row.id === id);
  const theirs = async (id: string, change: object) =>
    send("PATCH", `/instances/${id}`, {
      expected_version: (await get()).doc_version,
      ...change,
    });
  const at = (x: number) => ({
    placement: {
      position: { x, y: 0, z: 0 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    },
  });
  const error = page.getByTestId("assembly-action-error");
  const rowB = page.locator(
    `[data-testid="instance-row"][data-instance-id="${idB}"]`,
  );
  const menu = async (id: string) => {
    await rowB.click({ button: "right" });
    await page.getByTestId(id).click();
  };
  const moveTo = async (x: string, before = async () => {}) => {
    await menu("instance-ctx-move");
    await page.getByTestId("move-x").fill(x);
    await before();
    await page.getByTestId("move-ok").click();
    await expect(page.getByTestId("move-panel")).toHaveCount(0, SLOW);
  };
  const x = async () => (await stored(idB)).placement.position.x;

  await moveTo("120", () => theirs(idB, at(95)));
  await expect(error).toContainText(CHANGED, SLOW);
  expect(await x()).toBe(95);
  await waitForSolved(page);

  // They moved the other one, and then a reply is lost: no word of either.
  await moveTo("120", () => theirs(idA, at(-5)));
  await expect.poll(x, SLOW).toBe(120);
  await expect(error).toHaveCount(0);
  await waitForSolved(page);
  const state = await loseOneReply(page, "**/instances/*");
  await moveTo("130");
  await expect.poll(x, SLOW).toBe(130);
  await waitForSolved(page);
  expect(state.lost).toBe(1);
  await expect(error).toHaveCount(0);

  await theirs(idB, at(140));
  await menu("instance-ctx-remove");
  await expect(error).toContainText(CHANGED, SLOW);
  await expect(rowB).toHaveCount(1);
  await waitForSolved(page);
  const removal = await loseOneReply(page, "**/instances/*", "DELETE");
  await menu("instance-ctx-remove");
  await expect(rowB).toHaveCount(0, SLOW);
  expect(removal.lost).toBe(1);
  await expect(error).toHaveCount(0);
});

test("a drawing's edits beside another window", async ({ page }) => {
  test.setTimeout(240_000);
  const { token } = await seedSession(page);
  await layOutPlate(page, token);
  await (await sideEdge(page, "left")).click();
  await page.getByTestId("dimension-type-start_edge_to_edge").click();
  await (await sideEdge(page, "right")).click();
  await page.getByTestId("dimension-type-edge_to_edge").click();
  await page.keyboard.press("Enter");
  await expect(dim(page, "100")).toHaveCount(1, SLOW);
  await expect(page.getByTestId("dimension-ghost")).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  const drawingId = new URL(page.url()).pathname.split("/").pop()!;
  const { get, send } = api(page, token, `/drawings/${drawingId}`);
  const dimensions = async () => (await get()).sheets[0].dimensions;
  const theirs = async (change: object) => {
    const [{ id, dimension }] = await dimensions();
    await send("PATCH", `/dimensions/${id}`, {
      expected_version: (await get()).doc_version,
      dimension: { ...dimension, ...change },
    });
  };
  const error = page.getByTestId("drawing-action-error");
  const grabbed = async () => {
    await page.waitForLoadState("networkidle");
    const box = await page.getByTestId("dimension-grab").first().boundingBox();
    if (box === null) throw new Error("no dimension");
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const menu = async (...ids: string[]) => {
    const { x, y } = await grabbed();
    await page.mouse.click(x, y, { button: "right" });
    for (const id of ids) await page.getByTestId(id).click();
  };
  const drag = async (by: number) => {
    const { x, y } = await grabbed();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + by, { steps: 6 });
    await page.mouse.up();
  };
  const place = async () => (await dimensions())[0].dimension.placement;

  // They wrote a suffix, which a move does not replace: both stay.
  await theirs({ suffix: "REF" });
  const before = await place();
  await drag(24);
  await expect.poll(place, SLOW).not.toEqual(before);
  expect((await dimensions())[0].dimension.suffix).toBe("REF");
  await expect(error).toHaveCount(0);
  const moved = await place();
  await drag(12);
  await expect.poll(place, SLOW).not.toEqual(moved);
  // They moved it: it stays where they put it.
  const put = { ...(await place()), offset_mm: 31 };
  await theirs({ placement: put });
  await drag(12);
  await expect(error).toContainText(CHANGED, SLOW);
  expect((await place()).offset_mm).toBe(31);
  await page.keyboard.press("Escape");
  await page.waitForLoadState("networkidle");

  // They gave it a tolerance where it had none.
  await theirs({ tolerance: { type: "basic" } });
  await menu("ctx-tolerance", "ctx-tolerance-reference");
  await expect(error).toContainText(CHANGED, SLOW);
  expect((await dimensions())[0].dimension.tolerance.type).toBe("basic");

  // They wrote a suffix, which a tolerance does not replace: both stay.
  await theirs({ suffix: "TYP" });
  await menu("ctx-tolerance", "ctx-tolerance-reference");
  await expect
    .poll(async () => (await dimensions())[0].dimension.tolerance.type, SLOW)
    .toBe("reference");
  expect((await dimensions())[0].dimension.suffix).toBe("TYP");
  await expect(error).toHaveCount(0);

  await theirs({ suffix: "2 PLACES" });
  await menu("ctx-delete");
  await expect(error).toContainText(CHANGED, SLOW);
  expect(await dimensions()).toHaveLength(1);
  const state = await loseOneReply(page, "**/dimensions/*", "DELETE");
  await menu("ctx-delete");
  await expect(page.getByTestId("dimension-grab")).toHaveCount(0, SLOW);
  expect(state.lost).toBe(1);
  await expect(error).toHaveCount(0);

  // A title block cell they typed in while it was open here.
  await page.waitForLoadState("networkidle");
  const openCell = async (key: string) => {
    await cell(page, key).first().click({ button: "right" });
    await page.getByTestId("ctx-edit-cell").click();
  };
  const input = page.getByTestId("sheet-cell-editor");
  await openCell("short_title_block");
  await expect(input).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(cell(page, "author")).toHaveCount(1, SLOW);
  await page.waitForLoadState("networkidle");
  await openCell("author");
  await expect(input).toBeFocused();
  const sheet = (await get()).sheets[0].sheet;
  await send("PATCH", `/sheets/${sheet.id}`, {
    expected_version: (await get()).doc_version,
    title_block: { ...sheet.title_block, author: "Theirs" },
  });
  await input.fill("Mine");
  await input.press("Enter");
  // Their text is on the sheet by then, and this one is there to copy.
  await expect(
    page.getByText("That cell was changed in another window"),
  ).toBeVisible(SLOW);
  await expect(page.getByTestId("drawing-sheet")).toContainText("Theirs", SLOW);
  expect((await get()).sheets[0].sheet.title_block.author).toBe("Theirs");
});
