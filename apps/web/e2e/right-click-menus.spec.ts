import { expect, type Locator, type Page, test } from "./fixtures";

import { showFeature } from "./partBrowser";
import { createFeature, seedCube } from "./partSeed";
import {
  createPartViaApi,
  expectSketchEntities,
  SCREENSHOT_DIR,
  seedSession,
  waitForFrames,
} from "./support";

/**
 * Right-click menus in the 3D view and in a sketch, by the rules of
 * docs/design/workspace-redesign/right-click.md: real right-clicks, holds and
 * key presses in the running app. That a right-drag pans and opens nothing is
 * `viewport-gestures` (part) and `sketch-orbit` (sketch).
 */

interface Point {
  x: number;
  y: number;
}

const line = (id: string, start: Point, end: Point) => ({
  id,
  kind: "line",
  start,
  end,
});

/** Two level lines, a slanted one, and a circle, all apart from each other. */
const SKETCH = {
  plane: { kind: "datum_plane", plane: "XY" },
  entities: [
    line("e1", { x: 5, y: 10 }, { x: 45, y: 10 }),
    line("e2", { x: 5, y: 20 }, { x: 45, y: 23 }),
    line("e3", { x: 55, y: 8 }, { x: 75, y: 26 }),
    { id: "e4", kind: "circle", center: { x: 90, y: 16 }, radius: 8 },
  ],
  constraints: [
    { kind: "horizontal", entity: "e1" },
    { kind: "distance", entity: "e1", value_mm: 40 },
  ],
};

const ON_E1 = { x: 15, y: 10 };
const ON_E2 = { x: 15, y: 20.75 };
const ON_E3 = { x: 65, y: 17 };
const EMPTY = { x: 30, y: 32 };

// Committed pictures are taken at twice the size (docs/screenshots).
test.use({
  deviceScaleFactor: process.env["UPDATE_SCREENSHOTS"] === undefined ? 1 : 2,
});

const menuOf = (page: Page): Locator =>
  page.getByTestId("viewport-context-menu");
const headingOf = (page: Page): Locator =>
  page.getByTestId("viewport-context-menu-heading");
const rowsOf = (page: Page): Locator => menuOf(page).getByRole("menuitem");

/** The real menu, for docs (kept only on a deliberate refresh: `fixtures`). */
const shoot = (page: Page, name: string) =>
  page.screenshot({ path: `${SCREENSHOT_DIR}/right-click/${name}.png` });

async function openPart(
  page: Page,
  name: string,
  seed?: (token: string, partId: string) => Promise<unknown>,
): Promise<void> {
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, name);
  await seed?.(token, part.id);
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("viewport")).toBeVisible();
}

/** Open a seeded sketch; answers with where a sketch point is on screen. */
async function openSketch(
  page: Page,
  name: string,
): Promise<(at: Point) => Point> {
  await openPart(page, name, (token, partId) =>
    createFeature(page, token, partId, {
      name: "Sketch1",
      feature: { type: "sketch", version: 1, params: SKETCH },
      expected_tree_version: 0,
    }),
  );
  await page.getByTestId("feature-row").first().click({ button: "right" });
  await page.getByTestId("tree-ctx-edit").click();
  await expect(page.getByTestId("sketch-strip")).toBeVisible();
  await expect(page.getByTestId("sketch-dro")).toBeVisible();

  await page.keyboard.press("g"); // snapping off, for raw readings
  const readout = async (axis: "x" | "y") =>
    Number.parseFloat(await page.getByTestId(`dro-${axis}`).innerText());
  const read = async (screen: Point, not?: Point): Promise<Point> => {
    await page.mouse.move(screen.x + 2, screen.y);
    await page.mouse.move(screen.x, screen.y);
    let at = { x: NaN, y: NaN };
    await expect
      .poll(
        async () => {
          at = { x: await readout("x"), y: await readout("y") };
          return Number.isFinite(at.x) && at.x !== not?.x;
        },
        { timeout: 15_000 },
      )
      .toBe(true);
    return at;
  };
  const s1 = { x: 640, y: 380 };
  const s2 = { x: 940, y: 640 };
  // The view eases onto the sheet: read until two passes agree.
  let p1 = await read(s1);
  await expect
    .poll(async () => {
      const last = p1;
      await page.mouse.move(s2.x, s2.y);
      p1 = await read(s1);
      return Math.hypot(p1.x - last.x, p1.y - last.y);
    })
    .toBeLessThan(0.02);
  const p2 = await read(s2, p1);
  await page.keyboard.press("g");
  const kx = (s2.x - s1.x) / (p2.x - p1.x);
  const ky = (s2.y - s1.y) / (p2.y - p1.y);
  return (at) => ({
    x: s1.x + (at.x - p1.x) * kx,
    y: s1.y + (at.y - p1.y) * ky,
  });
}

/** The live sketch's entities, by id. */
const entityIds = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const path = "/src/sketch/store.ts";
    const { useSketchStore } = await import(/* @vite-ignore */ path);
    return useSketchStore.getState().entities.map((e: { id: string }) => e.id);
  });

const rightClick = (page: Page, at: Point) =>
  page.mouse.click(at.x, at.y, { button: "right" });

const selection = (page: Page): Locator =>
  page.getByTestId("selection-readout");

/** Select these, one after another. */
async function select(page: Page, places: readonly Point[]): Promise<void> {
  for (const [index, at] of places.entries()) {
    await page.mouse.click(at.x, at.y);
    if (index === 0) await page.keyboard.down("Shift");
  }
  await page.keyboard.up("Shift");
  await expect(selection(page)).toContainText(`${places.length} ent`);
}

/** One finger, down at `at`, held for `ms`, then lifted. */
async function hold(
  page: Page,
  at: Point | Locator,
  ms: number,
): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  let point: Point;
  if ("x" in at) {
    point = at;
  } else {
    // Measured once the page is laid out for touch, which comes after the
    // command's own answer: the timeline's marks are wider for a finger.
    await page.waitForFunction(() => matchMedia("(pointer: coarse)").matches);
    await waitForFrames(page, 2);
    const box = await at.boundingBox();
    if (box === null) throw new Error("nothing there to hold");
    point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [point],
  });
  await page.waitForTimeout(ms);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await cdp.detach();
}

test.describe("the part's empty-space menu", () => {
  test("lists the view and the create commands, and says why one is gray", async ({
    page,
  }) => {
    await openPart(page, "Right-click: empty part");
    await rightClick(page, { x: 1000, y: 700 });
    await expect(rowsOf(page).first()).toHaveAccessibleName("New sketch");
    const section = page.getByTestId("ctx-section");
    await expect(section).toHaveAttribute("aria-disabled", "true");
    await expect(section).toContainText("Needs a body");
    await shoot(page, "part-empty-space");
    await expect(page.getByTestId("ctx-show-all")).toHaveCount(0);

    await page.getByTestId("ctx-new-sketch").click();
    await expect(menuOf(page)).toHaveCount(0);
    await expect(page.getByTestId("plane-XY")).toBeVisible();
  });

  test("opened while the part loads, its rows come alive in place", async ({
    page,
  }) => {
    const { token } = await seedSession(page);
    const part = await createPartViaApi(page, token, "Right-click: loading");
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(`**/parts/${part.id}/features*`, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`/parts/${part.id}`);
    await expect(page.getByTestId("viewport")).toBeVisible();
    await rightClick(page, { x: 1000, y: 700 });
    const section = page.getByTestId("ctx-section");
    await expect(section).toContainText("Loading the part");
    release();
    await expect(section).toContainText("Needs a body");
    await page.getByTestId("ctx-new-sketch").click();
    await expect(page.getByTestId("plane-XY")).toBeVisible();
  });

  test("repeats the last command from the top row", async ({ page }) => {
    await openPart(page, "Right-click: repeat");
    await page.getByTestId("tool-datum").click();
    await expect(page.getByTestId("datum-editor")).toBeVisible();
    await page.getByTestId("datum-cancel").click();

    await rightClick(page, { x: 1000, y: 700 });
    await expect(rowsOf(page).first()).toHaveAccessibleName("Repeat Plane");
    // It stands in for the command's own row.
    await expect(menuOf(page).getByText("Plane", { exact: true })).toHaveCount(
      0,
    );
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("datum-editor")).toBeVisible();
  });

  test("Shift+F10 opens it, and the arrows walk into More", async ({
    page,
  }) => {
    await openPart(page, "Right-click: keyboard");
    await page.keyboard.press("Shift+F10");
    await expect(menuOf(page)).toBeVisible();
    // It may open while the part still loads, with New sketch gray at first.
    const first = page.getByTestId("ctx-new-sketch");
    await expect(first).not.toHaveAttribute("aria-disabled");
    await page.keyboard.press("Home");
    await expect(first).toBeFocused();
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("ctx-view-front")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(menuOf(page)).toHaveCount(0);
    await expect(page.getByTestId("viewport")).toHaveAttribute(
      "data-view",
      "front",
    );
  });

  test("a held finger opens it with 40 px rows; a tap does not", async ({
    page,
  }) => {
    await openPart(page, "Right-click: touch");
    await hold(page, { x: 1000, y: 700 }, 120);
    await expect(menuOf(page)).toHaveCount(0);
    await hold(page, { x: 1000, y: 700 }, 800);
    await expect(menuOf(page)).toBeVisible();
    const row = await page.getByTestId("ctx-new-sketch").boundingBox();
    expect(row?.height ?? 0).toBeGreaterThanOrEqual(40);
  });

  test("on a face, it is about the face", async ({ page }) => {
    await openPart(page, "Right-click: face", (token, partId) =>
      seedCube(page, token, partId),
    );
    await expect(page.getByTestId("body-inspector")).toBeVisible({
      timeout: 30_000,
    });
    const box = await page.getByTestId("viewport").boundingBox();
    const middle = {
      x: (box?.x ?? 0) + (box?.width ?? 0) / 2,
      y: (box?.y ?? 0) + (box?.height ?? 0) / 2,
    };
    await page.mouse.move(middle.x, middle.y);
    await expect(page.getByTestId("sketch-proposal")).toBeVisible();
    await rightClick(page, middle);
    await expect(headingOf(page)).toHaveText("Face");
    await shoot(page, "part-face");
    await page.getByTestId("ctx-sketch-here").click();
    await expect(page.getByTestId("sketch-step")).toContainText("Face", {
      timeout: 30_000,
    });
  });
});

test.describe("the browser's rows and the timeline", () => {
  const seeded = async (page: Page, name: string) => {
    await openPart(page, name, (token, partId) =>
      seedCube(page, token, partId),
    );
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 40_000,
    });
  };

  test("a feature, a body and a nested sketch each get the one menu", async ({
    page,
  }) => {
    await seeded(page, "Right-click: rows");
    const cube = await showFeature(page, 1);
    await cube.click({ button: "right" });
    const menu = page.getByTestId("tree-context-menu");
    await expect(page.getByTestId("tree-context-menu-heading")).toHaveText(
      "Extrude1",
    );
    // Delete is last, with More above it, and closing it selects nothing.
    await expect(menu.getByRole("menuitem").last()).toHaveAccessibleName(
      "Delete",
    );
    await page.getByTestId("ctx-more").click();
    await expect(page.getByTestId("tree-ctx-users")).toContainText(
      "Nothing uses it",
    );
    await shoot(page, "tree-feature");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(cube).toHaveAttribute("aria-selected", "false");

    await page.getByTestId("body-select-0").click({ button: "right" });
    await expect(page.getByTestId("body-context-menu-heading")).toHaveText(
      "Body 1",
    );
    await expect(page.getByTestId("body-ctx-isolate")).toContainText(
      "This part has only one body",
    );
    await shoot(page, "tree-body");
    // The key a row prints runs it.
    await page.keyboard.press("v");
    await expect(page.getByTestId("body-context-menu")).toHaveCount(0);
    await expect(page.getByTestId("body-row")).toHaveAttribute(
      "data-visibility",
      "hidden",
    );
    await page.getByTestId("body-select-0").click({ button: "right" });
    await page.getByTestId("body-ctx-show-all").click();
    await expect(page.getByTestId("body-row")).toHaveAttribute(
      "data-visibility",
      "solid",
    );

    await (await showFeature(page, 0)).click({ button: "right" });
    await expect(page.getByTestId("tree-context-menu-heading")).toHaveText(
      "Sketch1",
    );
    await page.getByTestId("ctx-more").click();
    await expect(page.getByTestId("tree-ctx-view")).toBeVisible();
    await shoot(page, "tree-sketch");
    await page.getByTestId("tree-ctx-view").click();
    await expect(menu).toHaveCount(0);
  });

  test("Shift+F10 and a held finger open it, on a row and on the timeline", async ({
    page,
  }) => {
    await seeded(page, "Right-click: rows by key and touch");
    const menu = page.getByTestId("tree-context-menu");
    const chip = page.getByTestId("timeline-chip-1");
    const item = page.getByTestId("feature-select-1");
    for (const thing of [item, chip]) {
      await thing.focus();
      await page.keyboard.press("Shift+F10");
      await expect(menu).toBeVisible();
      await expect(menuOf(page)).toHaveCount(0);
      await page.keyboard.press("End");
      await expect(page.getByTestId("tree-ctx-delete")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      await expect(thing).toBeFocused();
    }
    for (const thing of [item, chip]) {
      await hold(page, thing, 800);
      await expect(menu).toBeVisible();
      const row = await page.getByTestId("tree-ctx-edit").boundingBox();
      expect(row?.height ?? 0).toBeGreaterThanOrEqual(40);
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      // Lifting the finger did not press what was under it.
      await expect(page.getByTestId("extrude-editor")).toHaveCount(0);
      await expect(item).toHaveAttribute("aria-selected", "false");
    }
  });
});

test.describe("closing a sketch menu changes nothing", () => {
  test("Escape brings the old selection back (CTXMENU-SELECT-STICKS)", async ({
    page,
  }) => {
    const at = await openSketch(page, "Right-click: selection");
    await select(page, [at(ON_E1), at(ON_E2)]);

    // Another line: the menu is about that one, and only while it is open.
    await rightClick(page, at(ON_E3));
    await expect(menuOf(page)).toBeVisible();
    await expect(selection(page)).toContainText("1 ent");
    await page.keyboard.press("Escape");
    await expect(menuOf(page)).toHaveCount(0);
    await expect(selection(page)).toContainText("2 ent");

    // One of the selected lines: the menu is about both.
    await rightClick(page, at(ON_E1));
    await expect(menuOf(page)).toBeVisible();
    await expect(selection(page)).toContainText("2 ent");
    await page.keyboard.press("Escape");
    await expect(menuOf(page)).toHaveCount(0);

    // A click on the sheet closes it, and does nothing else.
    await rightClick(page, at(ON_E3));
    await expect(selection(page)).toContainText("1 ent");
    const empty = at(EMPTY);
    await page.mouse.click(empty.x, empty.y);
    await expect(menuOf(page)).toHaveCount(0);
    await expect(selection(page)).toContainText("2 ent");
    await page.mouse.click(empty.x, empty.y);
    await expect(selection(page)).toContainText("nothing selected");
  });
});

test.describe("the sketch's menus", () => {
  test("two lines: names them, offers what fits, and one row does it", async ({
    page,
  }) => {
    const at = await openSketch(page, "Right-click: two lines");
    await select(page, [at(ON_E1), at(ON_E2)]);
    await rightClick(page, at(ON_E2));
    await expect(headingOf(page)).toHaveText("2 lines");
    await expect(page.getByTestId("ctx-constrain-parallel")).toBeVisible();
    await expect(page.getByTestId("ctx-constrain-tangent")).toHaveCount(0);
    await shoot(page, "sketch-two-lines");
    await page.getByTestId("ctx-constrain-parallel").click();
    await expect(page.locator('[data-kind="parallel"]')).not.toHaveCount(0);

    // The next pair repeats it from the top row, with Enter.
    await select(page, [at(ON_E1), at(ON_E3)]);
    await rightClick(page, at(ON_E3));
    await expect(rowsOf(page).first()).toHaveAccessibleName("Repeat Parallel");
    await page.keyboard.press("Escape");
    await expect(selection(page)).toContainText("2 ent");
  });

  test("a line, a point, a dimension, a mark and empty space each get their own", async ({
    page,
  }) => {
    const at = await openSketch(page, "Right-click: each thing");
    const seen = async (heading: string, row: string, shot: string) => {
      await expect(headingOf(page)).toContainText(heading);
      await expect(page.getByTestId(row)).toBeVisible();
      await shoot(page, shot);
      await page.keyboard.press("Escape");
      await expect(menuOf(page)).toHaveCount(0);
    };
    await rightClick(page, at(ON_E1));
    // The seeded line is already horizontal: gray, and it says so.
    await expect(page.getByTestId("ctx-constrain-horizontal")).toContainText(
      "Already horizontal",
    );
    await seen("Line", "ctx-tool-trim", "sketch-line");
    await rightClick(page, at({ x: 5, y: 20 }));
    await seen("Endpoint", "ctx-line-from-here", "sketch-point");
    await page.getByTestId("glyph-1").click({ button: "right" });
    await seen("40", "ctx-dimension-driving", "sketch-dimension");
    await page.getByTestId("glyph-0").click({ button: "right" });
    await seen("Horizontal", "ctx-constraint-delete", "sketch-mark");

    await rightClick(page, at(EMPTY));
    await expect(headingOf(page)).toHaveCount(0);
    await shoot(page, "sketch-empty");
    await page.getByTestId("ctx-tool-circle").click();
    await expect(page.getByTestId("tool-circle")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("acts on the line under the pointer, not a selected one close by", async ({
    page,
  }) => {
    const at = await openSketch(page, "Right-click: close lines");
    // A line 6 px above e1: inside the 8 px a click may miss by.
    await page.evaluate(
      async (gap) => {
        const path = "/src/sketch/store.ts";
        const { useSketchStore } = await import(/* @vite-ignore */ path);
        const { entities, revision } = useSketchStore.getState();
        useSketchStore.setState({
          entities: [
            ...entities,
            {
              id: "e9",
              kind: "line",
              start: { x: 5, y: 10 + gap },
              end: { x: 45, y: 10 + gap },
              construction: false,
            },
          ],
          revision: revision + 1,
        });
      },
      6 / Math.abs(at({ x: 0, y: 1 }).y - at({ x: 0, y: 0 }).y),
    );
    const on = at(ON_E1);
    await page.mouse.click(on.x, on.y + 2);
    await rightClick(page, { x: on.x + 30, y: on.y - 6 });
    await page.getByTestId("ctx-sketch-delete").click();
    const left = await entityIds(page);
    expect(left).toContain("e1");
    expect(left).not.toContain("e9");
  });

  test("of two lines in one place, deletes the one clicked through to", async ({
    page,
  }) => {
    const at = await openSketch(page, "Right-click: stacked lines");
    await page.evaluate(async () => {
      const path = "/src/sketch/store.ts";
      const { useSketchStore } = await import(/* @vite-ignore */ path);
      const { entities, revision } = useSketchStore.getState();
      const twin = { ...entities[0], id: "e9" };
      useSketchStore.setState({
        entities: [...entities, twin],
        revision: revision + 1,
      });
    });
    const on = at(ON_E1);
    await page.mouse.click(on.x, on.y);
    await page.waitForTimeout(700); // two clicks, not a double-click
    await page.mouse.click(on.x, on.y);
    await rightClick(page, on);
    await page.getByTestId("ctx-sketch-delete").click();
    const left = await entityIds(page);
    expect(left).toContain("e1");
    expect(left).not.toContain("e9");
  });

  test("Shift+F10 opens it on the selection, beside it", async ({ page }) => {
    const at = await openSketch(page, "Right-click: sketch keyboard");
    await select(page, [at(ON_E3)]);
    await page.keyboard.press("Shift+F10");
    await expect(headingOf(page)).toHaveText("Line");
    const box = await menuOf(page).boundingBox();
    const near = at({ x: 55, y: 8 });
    expect(Math.abs((box?.x ?? 0) - near.x)).toBeLessThan(40);
    await page.keyboard.press("v");
    await expect(page.locator('[data-kind="vertical"]')).toHaveCount(1);
  });

  test("a held finger opens the menu of what is under it", async ({ page }) => {
    const at = await openSketch(page, "Right-click: sketch touch");
    await hold(page, at(ON_E3), 800);
    await expect(headingOf(page)).toHaveText("Line");
    await page.keyboard.press("Escape");
    await expect(selection(page)).toContainText("nothing selected");
  });
});

test.describe("while a command is open", () => {
  test("drawing a line: take a point back, then end it", async ({ page }) => {
    await openPart(page, "Right-click: drawing");
    await page.getByTestId("new-sketch").click();
    await page.getByTestId("plane-XY").click();
    await expect(page.getByTestId("sketch-step")).toHaveText("On XY");
    await page.keyboard.press("l");
    const click = async (x: number, y: number) => {
      await page.mouse.move(x, y);
      await page.mouse.click(x, y);
    };
    await click(650, 640);
    await click(900, 640);
    await click(1020, 520);
    await expectSketchEntities(page, 2);
    const aside = { x: 1100, y: 420 };
    await rightClick(page, aside);
    await expect(headingOf(page)).toHaveText("Line");
    await shoot(page, "drawing-a-line");
    await page.getByTestId("ctx-command-undo-point").click();
    await expectSketchEntities(page, 1);

    // Still drawing, from the point before.
    await click(860, 430);
    await expectSketchEntities(page, 2);
    await rightClick(page, aside);
    await page.getByTestId("ctx-command-end-line").click();
    await expect(page.getByTestId("tool-line")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expectSketchEntities(page, 2);
  });

  test("a point taken back after a save keeps the lines joined", async ({
    page,
  }) => {
    const at = await openSketch(page, "Right-click: undo after a save");
    await page.keyboard.press("g"); // off, so the first line is a little askew
    await page.keyboard.press("l");
    const click = async (sketch: Point) => {
      const p = at(sketch);
      await page.mouse.move(p.x, p.y);
      await page.mouse.click(p.x, p.y);
    };
    const solved = page.waitForResponse((r) => r.url().includes("/evaluate"));
    await click({ x: 10, y: 34 });
    await click({ x: 40, y: 35.2 });
    await click({ x: 52, y: 27 });
    await solved;
    await page.waitForTimeout(1500); // the answer to the LAST edit, adopted
    const aside = at({ x: 62, y: 34 });
    await rightClick(page, aside);
    await page.getByTestId("ctx-command-undo-point").click();
    await click({ x: 56, y: 40 });
    const joints = await page.evaluate(async () => {
      const path = "/src/sketch/store.ts";
      const { useSketchStore } = await import(/* @vite-ignore */ path);
      const { entities, constraints } = useSketchStore.getState();
      const last = entities.at(-1).id;
      return constraints.filter(
        (c: { kind: string; a: { entity: string } }) =>
          c.kind === "coincident" && c.a.entity === last,
      ).length;
    });
    expect(joints).toBe(1);
  });

  test("Undo last point never takes an older line the chain began on", async ({
    page,
  }) => {
    const at = await openSketch(page, "Right-click: an older line");
    await page.keyboard.press("g");
    await page.keyboard.press("l");
    const click = async (sketch: Point) => {
      const p = at(sketch);
      await page.mouse.move(p.x, p.y);
      await page.mouse.click(p.x, p.y);
    };
    await click({ x: 10, y: 34 });
    await click({ x: 40, y: 35.2 });
    await page.keyboard.press("Escape");
    await click({ x: 40, y: 35.2 });
    await page.waitForTimeout(4000); // the save levels the line, moving its end
    const older = await entityIds(page);
    await click({ x: 52, y: 27 });
    await page.waitForTimeout(3000);
    expect(await entityIds(page)).toHaveLength(older.length + 1);

    const undo = page.getByTestId("ctx-command-undo-point");
    const aside = at({ x: 62, y: 34 });
    await rightClick(page, aside);
    await undo.click();
    expect(await entityIds(page)).toEqual(older);
    await rightClick(page, aside);
    await expect(page.getByTestId("ctx-command-end-line")).toBeVisible();
    await expect(undo).toHaveCount(0);
  });

  test("a feature: OK, Cancel and Clear picks", async ({ page }) => {
    await openPart(page, "Right-click: fillet", (token, partId) =>
      seedCube(page, token, partId),
    );
    await expect(page.getByTestId("body-inspector")).toBeVisible({
      timeout: 30_000,
    });
    await page.getByTestId("new-fillet").click();
    await expect(page.getByTestId("fillet-editor")).toBeVisible();
    await page.getByTestId("fillet-mode-pick").click();
    await page.locator('[data-testid^="edge-pick-"]').first().click();
    await expect(page.getByTestId("selected-count")).toHaveText(
      "1 edge picked",
    );
    await rightClick(page, { x: 1150, y: 760 });
    await expect(headingOf(page)).toHaveText("Fillet, 1 edge");
    await shoot(page, "command-fillet");
    await page.getByTestId("ctx-command-clear-picks").click();
    await rightClick(page, { x: 1150, y: 760 });
    await expect(headingOf(page)).toHaveText("Fillet");
    await expect(page.getByTestId("ctx-command-clear-picks")).toHaveCount(0);
    // Escape closes the menu, and leaves the command alone.
    await page.keyboard.press("Escape");
    await expect(menuOf(page)).toHaveCount(0);
    await expect(page.getByTestId("fillet-editor")).toBeVisible();
    await rightClick(page, { x: 1150, y: 760 });
    await page.getByTestId("ctx-command-cancel").click();
    await expect(page.getByTestId("fillet-editor")).toHaveCount(0);
  });
});
