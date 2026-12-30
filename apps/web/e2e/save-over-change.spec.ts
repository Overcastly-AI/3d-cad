/**
 * A SAVE NEVER REPLACES A CHANGE THE USER WAS NOT SHOWN, AND NEVER CRIES WOLF.
 *
 * "Theirs" is the other window, written through the API while a form is open
 * here. The forms that save a whole object: a sketch (and its draft), a feature,
 * a joint, a pattern, a mirror and a dimension. The other half is a reply lost
 * after the server saved: that is this window's own save, not a change.
 */
import { setupTwoInstances, waitForSolved } from "./assemblyFlow";
import { dim, layOutPlate, sideEdge } from "./drawingBench";
import { expect, type Page, test } from "./fixtures";
import { openEditor, pickHoleCentres } from "./jointFlow";
import { showFeature } from "./partBrowser";
import { commitPattern, openPatternDialog } from "./patternFlow";
import { seedCube } from "./partSeed";
import { api, loseOneReply } from "./otherWindow";
import { quiet } from "./quiet";
import { createPartViaApi, seedSession } from "./support";

const SLOW = { timeout: 30_000 };
const CHANGED = "changed after you opened it";

/** A 20 mm cube, opened from the register so Back is an in-app step. */
async function openCube(page: Page) {
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, "Cube");
  await seedCube(page, account.token, part.id);
  const { get, send } = api(page, account.token, `/parts/${part.id}`);
  await page.goto("/");
  await page.getByTestId("part-open").first().click();
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 60_000,
  });
  const sizes = (params: { constraints: Record<string, unknown>[] }) =>
    params.constraints.filter((row) => row.kind === "distance");
  return {
    partId: part.id,
    tree: () => get("/features"),
    send,
    depth: async () =>
      (await get("/features")).features[1].feature.params.distance_mm,
    dims: async () =>
      sizes((await get("/features")).features[0].feature.params).map(
        (row) => row.value_mm,
      ),
    theirs: async (value: number, width?: number) => {
      const tree = await get("/features");
      const [sketch] = tree.features;
      const [first, second] = sizes(sketch.feature.params);
      second!.value_mm = value;
      if (width !== undefined) first!.value_mm = width;
      await send("PATCH", `/features/${sketch.id}`, {
        expected_tree_version: tree.tree_version,
        feature: sketch.feature,
      });
    },
  };
}

async function openSketch(page: Page) {
  await (await showFeature(page, 0)).dblclick();
  await expect(page.getByTestId("sketch-strip")).toBeVisible();
}

async function widen(page: Page, value: string) {
  await page
    .locator('[data-testid^="glyph-"][data-kind="distance"]')
    .first()
    .click();
  const input = page.getByTestId("dimension-input");
  await input.fill(value);
  await input.press("Enter");
}

const refusal = (page: Page) => page.getByTestId("sketch-save-error");

/** The restored drawing is on screen, refused, and saved only by Save. */
async function saveRestored(
  page: Page,
  dims: () => Promise<unknown[]>,
  stored: number[],
) {
  await expect(page.getByTestId("sketch-draft-restored")).toBeVisible(SLOW);
  await expect(refusal(page)).toContainText("changed in another window", SLOW);
  expect(await dims()).toEqual(stored);
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0, SLOW);
  expect(await dims()).toEqual([28, 20]);
}

test("a restored sketch draft does not replace their change unasked", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { theirs, dims } = await openCube(page);
  await openSketch(page);
  await theirs(44);
  await widen(page, "28");
  await expect(refusal(page)).toContainText("changed in another window", SLOW);
  await page.goBack();
  await page.getByTestId("leave-sketch-leave").click();
  await page.getByTestId("part-open").first().click();
  await saveRestored(page, dims, [20, 44]);
});

for (const older of [false, true]) {
  test(`nor one whose save never got through${older ? ", from an older build" : ""}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const { theirs, dims, partId } = await openCube(page);
    await openSketch(page);
    await page.route("**/features/*", (route) =>
      route.request().method() === "PATCH" ? route.abort() : route.continue(),
    );
    await widen(page, "28");
    await expect(refusal(page)).toBeVisible(SLOW);
    expect(await dims()).toEqual([20, 20]);
    await theirs(44);
    await page.unroute("**/features/*");
    if (older) {
      await page.addInitScript((id) => {
        const old = `loft.sketch-draft.v1.${id}`;
        const key = Object.keys(localStorage).find((k) => k.startsWith(old));
        if (key === undefined || sessionStorage.getItem("stripped")) return;
        sessionStorage.setItem("stripped", "yes");
        const draft = JSON.parse(localStorage.getItem(key)!);
        delete draft.base;
        delete draft.sent;
        delete draft.sentAt;
        localStorage.removeItem(key);
        localStorage.setItem(old, JSON.stringify(draft));
      }, partId);
    }
    await page.reload();
    await saveRestored(page, dims, [20, 44]);
  });
}

test("a sketch save whose reply was lost is this window's own", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { dims } = await openCube(page);
  await openSketch(page);
  const state = await loseOneReply(page, "**/features/*");
  await widen(page, "28");
  await expect.poll(dims, SLOW).toContain(28);
  await widen(page, "31");
  await expect.poll(dims, SLOW).toContain(31);
  expect(state.lost).toBe(1);
  await expect(refusal(page)).toHaveCount(0);
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0, SLOW);
});

test("a feature save whose reply was lost is saved once", async ({ page }) => {
  test.setTimeout(120_000);
  const { tree, depth } = await openCube(page);
  const before = (await tree()).tree_version;
  await page.getByTestId("feature-select-1").dblclick();
  const state = await loseOneReply(page, "**/features/*");
  await page.getByTestId("extrude-distance").fill("33");
  await page.getByTestId("extrude-submit").click();
  await expect(page.getByTestId("extrude-editor")).toBeHidden(SLOW);
  expect(state.lost).toBe(1);
  expect(await depth()).toBe(33);
  expect((await tree()).tree_version).toBe(before + 1);
});

/** Saves are stored, their replies lost, and nothing can be read back. */
async function cutOff(page: Page) {
  const state = { lost: 0 };
  await page.route("**/api/v1/parts/*/features**", async (route) => {
    if (route.request().method() === "PATCH") {
      await route.fetch();
      state.lost += 1;
    }
    await route.abort();
  });
  return state;
}

for (const then of ["reloads", "draws on"]) {
  test(`their undo of a save whose reply was lost stays, when this window ${then}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const { dims, tree, send } = await openCube(page);
    await openSketch(page);
    const state = await cutOff(page);
    await widen(page, "28");
    await expect.poll(dims, SLOW).toContain(28);
    await expect(refusal(page)).toBeVisible(SLOW);
    expect(state.lost).toBe(1);
    const undo = { expected_tree_version: (await tree()).tree_version };
    await send("POST", "/undo", undo);
    expect(await dims()).toEqual([20, 20]);
    await page.unrouteAll();
    if (then === "reloads") await page.reload();
    else await widen(page, "31");
    await expect(refusal(page)).toContainText(
      "changed in another window",
      SLOW,
    );
    expect(await dims()).toEqual([20, 20]);
    // Asked once; the click saves it.
    await page.getByTestId("sketch-save").click();
    await expect(page.getByTestId("sketch-strip")).toHaveCount(0, SLOW);
    expect(await dims()).toContain(then === "reloads" ? 28 : 31);
  });
}

test("a body renamed here is no other window's change", async ({ page }) => {
  test.setTimeout(120_000);
  const { dims } = await openCube(page);
  await openSketch(page);
  const state = await cutOff(page);
  await widen(page, "28");
  await expect.poll(dims, SLOW).toContain(28);
  await expect(refusal(page)).toBeVisible(SLOW);
  expect(state.lost).toBe(1);
  await page.unrouteAll();
  await page.getByTestId("body-select-0").click({ button: "right" });
  await page.getByTestId("body-ctx-rename").click();
  const name = page.getByTestId("body-rename-0");
  await name.fill("Block");
  const renamed = page.waitForResponse(
    (reply) => reply.request().method() === "PATCH" && reply.ok(),
  );
  await name.press("Enter");
  await renamed;
  await widen(page, "31");
  await expect.poll(dims, SLOW).toContain(31);
  await expect(refusal(page)).toHaveCount(0);
});

test("the same for a feature's OK", async ({ page }) => {
  test.setTimeout(120_000);
  const { depth, tree, send } = await openCube(page);
  await page.getByTestId("feature-select-1").dblclick();
  await cutOff(page);
  await page.getByTestId("extrude-distance").fill("33");
  await page.getByTestId("extrude-submit").click();
  await expect(page.getByTestId("extrude-error")).toBeVisible(SLOW);
  expect(await depth()).toBe(33);
  const undo = { expected_tree_version: (await tree()).tree_version };
  await send("POST", "/undo", undo);
  await page.unrouteAll();
  await page.getByTestId("extrude-submit").click();
  await expect(page.getByTestId("extrude-error")).toContainText(CHANGED, SLOW);
  expect(await depth()).toBe(20);
  await page.getByTestId("extrude-submit").click();
  await expect(page.getByTestId("extrude-editor")).toBeHidden(SLOW);
  expect(await depth()).toBe(33);
});

for (const slow of [false, true]) {
  test(`a value refused here and then stored by them is theirs${slow ? ", on a slow server" : ""}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const { dims, theirs } = await openCube(page);
    await openSketch(page);
    if (slow) {
      // The tree is read slowly after the refusal. A second save of the same
      // edit, queued behind that, would find their value stored, take it for
      // its own and withdraw the warning.
      await page.route("**/features", async (route) => {
        if (route.request().method() === "GET")
          await new Promise((done) => setTimeout(done, 1500));
        await route.continue();
      });
    }
    await theirs(44);
    await widen(page, "28");
    await expect(refusal(page)).toContainText(
      "changed in another window",
      SLOW,
    );
    await theirs(20, 28);
    await page.waitForTimeout(slow ? 5000 : 0);
    await widen(page, "31");
    await page.waitForTimeout(3000);
    await expect(refusal(page)).toContainText(
      "changed in another window",
      SLOW,
    );
    expect(await dims()).toEqual([28, 20]);
  });
}

test("two windows of one browser each keep their own drawing", async ({
  page,
  context,
}) => {
  test.setTimeout(150_000);
  const { dims, partId } = await openCube(page);
  await openSketch(page);
  const two = await context.newPage();
  await two.goto(`/parts/${partId}`);
  await expect(two.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 60_000,
  });
  await openSketch(two);
  await widen(two, "24");
  await expect.poll(dims, SLOW).toContain(24);
  await widen(page, "28");
  await expect(refusal(page)).toContainText("changed in another window", SLOW);
  // Their next save is stored, and leaves this window's drawing.
  await widen(two, "25");
  await expect.poll(dims, SLOW).toContain(25);
  await quiet(two);
  const stored = (await dims()) as number[];
  await page.goBack();
  await page.getByTestId("leave-sketch-leave").click();
  await page.getByTestId("part-open").first().click();
  await saveRestored(page, dims, stored);
});

test("quick edits on a slow server are never taken for another window's", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const { dims, depth } = await openCube(page);
  await openSketch(page);
  // Every answer is late by its own amount, so reads and saves overtake.
  const late = [900, 200, 1500, 400, 100, 700];
  let turn = 0;
  await page.route("**/features**", async (route) => {
    const response = await route.fetch();
    await new Promise((done) => setTimeout(done, late[turn++ % late.length]));
    await route.fulfill({ response });
  });
  for (let edit = 0; edit < 10; edit += 1) {
    await widen(page, `${21 + edit}`);
    await page.waitForTimeout([150, 600, 900, 350, 1300][edit % 5]!);
    await expect(refusal(page)).toHaveCount(0);
  }
  await expect.poll(dims, SLOW).toContain(30);
  await expect(refusal(page)).toHaveCount(0);
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0, SLOW);

  // Straight back into a feature just saved, before the tree is read again.
  for (const value of ["33", "36"]) {
    await page.getByTestId("feature-select-1").dblclick();
    if (value === "36") {
      await expect(page.getByTestId("extrude-distance")).toHaveValue(/^33/);
    }
    await page.getByTestId("extrude-distance").fill(value);
    await page.getByTestId("extrude-submit").click();
    await expect(page.getByTestId("extrude-editor")).toBeHidden(SLOW);
  }
  expect(await depth()).toBe(36);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("undo under an open feature editor", async ({ page }) => {
  test.setTimeout(120_000);
  const { tree, depth, send } = await openCube(page);
  const edit = async (value: string) => {
    await page.getByTestId("feature-select-1").dblclick();
    await page.getByTestId("extrude-distance").fill(value);
  };
  await edit("33");
  await page.getByTestId("extrude-submit").click();
  await expect(page.getByTestId("extrude-editor")).toBeHidden(SLOW);

  // This window's own undo is the browser's, for the typing: the part stays.
  await edit("36");
  await page.keyboard.press("Control+z");
  await page
    .getByTestId("extrude-editor")
    .locator("header, h2")
    .first()
    .click();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(1000);
  expect(await depth()).toBe(33);
  await page.getByTestId("extrude-distance").fill("36");

  // The other window's undo takes the feature back: a change like any other.
  await send("POST", "/undo", {
    expected_tree_version: (await tree()).tree_version,
  });
  expect(await depth()).toBe(20);
  await page.getByTestId("extrude-submit").click();
  await expect(page.getByTestId("extrude-error")).toContainText(CHANGED, SLOW);
  expect(await depth()).toBe(20);
  await page.getByTestId("extrude-submit").click();
  await expect(page.getByTestId("extrude-editor")).toBeHidden(SLOW);
  expect(await depth()).toBe(36);
});

test("joint, pattern and mirror save beside another window", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const { idA, idB, token, assemblyId } = await setupTwoInstances(page);
  const { get, send } = api(page, token, `/assemblies/${assemblyId}`);
  await pickHoleCentres(page, idA, idB);
  await page.getByTestId("joint-motion-cylindrical").click();
  await page.getByTestId("joint-linValue").fill("0");
  await page.getByTestId("joint-ok").click();
  await expect(page.getByTestId("joint-dialog")).toBeHidden(SLOW);
  await waitForSolved(page);
  await page.keyboard.press("Escape");
  await openPatternDialog(page, idA);
  await page.getByTestId("pattern-count").fill("2");
  await page.getByTestId("pattern-spacing").fill("90 mm");
  await commitPattern(page, 1);
  await page.getByTestId("mirror-components").click();
  await page.getByTestId(`mirror-seed-${idB}`).check();
  await page.getByTestId("mirror-plane").selectOption("xy");
  await page.getByTestId("mirror-offset").fill("60 mm");
  await page.getByTestId("mirror-ok").click();
  await expect(page.getByTestId("mirror-dialog")).toBeHidden(SLOW);
  await waitForSolved(page);

  let names = 0;
  const elsewhere = async () =>
    send("PATCH", `/instances/${idB}`, {
      expected_version: (await get()).doc_version,
      name: `Renamed ${++names}`,
    });
  const run = async (
    what: string,
    open: () => Promise<void>,
    fill: (turn: number) => Promise<void>,
    theirs: () => Promise<void>,
    mine: () => Promise<unknown>,
    values: unknown[],
  ) => {
    const ok = page.getByTestId(`${what}-ok`);
    const dialog = page.getByTestId(`${what}-dialog`);
    // Their change is to something else: one OK saves.
    await open();
    await elsewhere();
    await fill(0);
    await ok.click();
    await expect(dialog).toBeHidden(SLOW);
    expect(await mine()).toEqual(values[0]);
    await waitForSolved(page);
    // To this one: told, and the second OK replaces it.
    await open();
    await theirs();
    const stored = await mine();
    await fill(1);
    await ok.click();
    await expect(page.getByTestId(`${what}-error`)).toContainText(
      CHANGED,
      SLOW,
    );
    expect(await mine()).toEqual(stored);
    await ok.click();
    await expect(dialog).toBeHidden(SLOW);
    expect(await mine()).toEqual(values[1]);
    await waitForSolved(page);
    // A lost reply: saved, and not taken for theirs.
    await open();
    await fill(2);
    const glob = `**/api/v1/assemblies/${assemblyId}/*/*`;
    const state = await loseOneReply(page, glob);
    await ok.click();
    await expect(dialog).toBeHidden(SLOW);
    await page.unroute(glob);
    expect(state.lost).toBe(1);
    expect(await mine()).toEqual(values[2]);
    await waitForSolved(page);
  };

  await run(
    "joint",
    () => openEditor(page),
    (turn) => page.getByTestId("joint-linValue").fill(`${turn + 1}`),
    async () => {
      const graph = await get();
      await send("PATCH", `/mates/${graph.mates[0].id}`, {
        expected_version: graph.doc_version,
        value: { ...graph.mates[0].mate.value, lin_mm: 7 },
      });
    },
    async () => (await get()).mates[0].mate.value.lin_mm,
    [1, 2, 3],
  );
  await run(
    "pattern",
    () => page.getByTestId("pattern-row").first().dblclick(),
    (turn) => page.getByTestId("pattern-spacing").fill(`${91 + turn} mm`),
    async () => {
      const graph = await get();
      const { id, pattern } = graph.patterns[0];
      await send("PATCH", `/patterns/${id}`, {
        expected_version: graph.doc_version,
        pattern: { ...pattern, flip: !pattern.flip },
      });
    },
    async () => {
      const { pattern } = (await get()).patterns[0];
      return [pattern.spacing_mm, pattern.flip];
    },
    [
      [91, false],
      [92, false],
      [93, false],
    ],
  );
  await run(
    "mirror",
    () => page.getByTestId("mirror-row").first().dblclick(),
    (turn) => page.getByTestId("mirror-offset").fill(`${61 + turn} mm`),
    async () => {
      const graph = await get();
      const { id, mirror } = graph.mirrors[0];
      await send("PATCH", `/mirrors/${id}`, {
        expected_version: graph.doc_version,
        mirror: { ...mirror, plane: { ...mirror.plane, offset_mm: 80 } },
      });
    },
    async () => (await get()).mirrors[0].mirror.plane.offset_mm,
    [61, 62, 63],
  );
});

test("a dimension saves beside another window", async ({ page }) => {
  test.setTimeout(180_000);
  const { token } = await seedSession(page);
  await layOutPlate(page, token);
  await (await sideEdge(page, "left")).click();
  await page.getByTestId("dimension-type-start_edge_to_edge").click();
  await (await sideEdge(page, "right")).click();
  await page.getByTestId("dimension-type-edge_to_edge").click();
  await page.keyboard.press("Enter");
  const drawingId = new URL(page.url()).pathname.split("/").pop()!;
  const { get, send } = api(page, token, `/drawings/${drawingId}`);
  const stored = async () => (await get()).sheets[0].dimensions[0];
  const text = async () => {
    const { prefix, suffix } = (await stored()).dimension;
    return [prefix ?? null, suffix ?? null];
  };
  const panel = page.getByTestId("dimension-properties");
  const ok = page.getByTestId("dimension-properties-ok");
  const open = async (printed: string, suffix: string) => {
    await expect(dim(page, printed)).toHaveCount(1, SLOW);
    // From the list: the sheet's own handle can lie under the view.
    await page.getByTestId("dimension-edit").click();
    await page.getByTestId("dimension-suffix").fill(suffix);
  };
  const theirs = async (change: (now: Record<string, unknown>) => object) => {
    const { id, dimension } = await stored();
    await send("PATCH", `/dimensions/${id}`, {
      expected_version: (await get()).doc_version,
      dimension: { ...dimension, ...change(dimension) },
    });
  };

  // They moved it, which this form does not hold: one OK, and it stays moved.
  await open("100", "A");
  const { offset_mm } = (await stored()).dimension.placement;
  await theirs(({ placement }) => ({
    placement: { ...(placement as object), offset_mm: offset_mm + 1 },
  }));
  await ok.click();
  await expect(panel).toHaveCount(0, SLOW);
  expect(await text()).toEqual([null, "A"]);
  expect((await stored()).dimension.placement.offset_mm).toBe(offset_mm + 1);

  // They changed its text: told, and the second OK replaces it.
  await open("100 A", "B");
  await theirs(() => ({ prefix: "2X" }));
  await ok.click();
  await expect(page.getByTestId("dimension-changed")).toContainText(
    CHANGED,
    SLOW,
  );
  expect(await text()).toEqual(["2X", "A"]);
  await ok.click();
  await expect(panel).toHaveCount(0, SLOW);
  expect(await text()).toEqual([null, "B"]);

  // A lost reply is not a change.
  await open("100 B", "C");
  const state = await loseOneReply(page, "**/dimensions/*");
  await ok.click();
  await expect(panel).toHaveCount(0, SLOW);
  expect(state.lost).toBe(1);
  expect(await text()).toEqual([null, "C"]);
  await expect(page.getByTestId("drawing-action-error")).toHaveCount(0);
});
