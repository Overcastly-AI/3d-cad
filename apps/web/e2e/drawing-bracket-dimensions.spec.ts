import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "./fixtures";

import { clickExport, closeOutput } from "./header";
import { seedSession } from "./support";

/**
 * The benchmark bracket (docs/reference-parts), fully dimensioned WITH THE MOUSE.
 *
 * Plate 100 x 60 x 8, a Ø30 boss 25 high with a Ø14 bore, and four Ø9 holes 10 mm
 * in from the corners. Every pick is a real pointer click at a point of the part as
 * the sheet draws it, so a covered target fails here as it fails for an engineer:
 *
 *  - the bore's circle lies inside the boss's, and both are picked by their curve
 *    (DRAW-CONCENTRIC-PICK); the boss offers no hole callout (DRAW-ERROR-PRINTS);
 *  - thickness, height and the bore's diameter are read off SECTION A-A
 *    (DRAW-SECTION-DIM), and follow the plate from 8 to 10 mm;
 *  - undo and redo step through it, by button and by keyboard (DRAW-NO-UNDO).
 */

const SHOTS = "../../docs/screenshots/drawing-bracket-dimensions";

test.use({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });

type Feature = { type: string; version: number; params: object };

const line = (id: string, a: [number, number], b: [number, number]) => ({
  id,
  kind: "line",
  construction: false,
  start: { x: a[0], y: a[1] },
  end: { x: b[0], y: b[1] },
});
const circle = (x: number, y: number, radius: number) => ({
  id: "c1",
  kind: "circle",
  construction: false,
  center: { x, y },
  radius,
});
const sketch = (entities: object[]): Feature => ({
  type: "sketch",
  version: 1,
  params: {
    plane: { kind: "datum_plane", plane: "XY" },
    entities,
    constraints: [],
  },
});
const extrude = (
  sketchId: string,
  distance: number,
  operation: "add" | "cut",
): Feature => ({
  type: "extrude",
  version: 1,
  params: {
    profile: { kind: "feature", feature_id: sketchId },
    distance_mm: distance,
    operation,
    direction: "normal",
  },
});

/** Build the bracket through the API; returns the part and how to re-thickness it. */
async function createBracket(page: Page, token: string) {
  const headers = { Authorization: `Bearer ${token}` };
  const made = await page.request.post("/api/v1/parts", {
    data: { name: "Benchmark bracket" },
    headers,
  });
  expect(made.ok()).toBe(true);
  const partId = ((await made.json()) as { id: string }).id;
  let version = 0;
  const add = async (name: string, feature: Feature): Promise<string> => {
    const response = await page.request.post(
      `/api/v1/parts/${partId}/features`,
      { data: { name, feature, expected_tree_version: version }, headers },
    );
    expect(response.ok(), await response.text()).toBe(true);
    const body = (await response.json()) as {
      feature: { id: string };
      tree_version: number;
    };
    version = body.tree_version;
    return body.feature.id;
  };
  const solid = async (
    name: string,
    entities: object[],
    height: number,
    operation: "add" | "cut" = "add",
  ) => {
    const id = await add(`${name} sketch`, sketch(entities));
    return { id: await add(name, extrude(id, height, operation)), sketch: id };
  };
  const plate = await solid(
    "Plate",
    [
      line("e1", [0, 0], [100, 0]),
      line("e2", [100, 0], [100, 60]),
      line("e3", [100, 60], [0, 60]),
      line("e4", [0, 60], [0, 0]),
    ],
    8,
  );
  await solid("Boss", [circle(50, 30, 15)], 25);
  await solid("Bore", [circle(50, 30, 7)], 50, "cut");
  const hole = await solid("Hole", [circle(10, 10, 4.5)], 50, "cut");
  const row = await add("Holes in x", {
    type: "pattern",
    version: 1,
    params: {
      pattern: {
        kind: "linear",
        direction: { x: 1, y: 0, z: 0 },
        spacing_mm: 80,
        count: 2,
      },
    },
  });
  const middle = await add("Mid plane", {
    type: "datum",
    version: 1,
    // The XZ datum's normal is -Y.
    params: { base: "XZ", offset_mm: -30, flip: false },
  });
  await add("Holes in y", {
    type: "mirror",
    version: 1,
    params: {
      plane: { kind: "feature", feature_id: middle },
      scope: {
        kind: "features",
        features: [hole.id, row].map((id) => ({
          kind: "feature",
          feature_id: id,
        })),
      },
    },
  });
  const setThickness = async (mm: number) => {
    const response = await page.request.patch(
      `/api/v1/parts/${partId}/features/${plate.id}`,
      {
        data: {
          feature: extrude(plate.sketch, mm, "add"),
          expected_tree_version: version,
        },
        headers,
      },
    );
    expect(response.ok(), await response.text()).toBe(true);
  };
  return { id: partId, setThickness };
}

/**
 * Where a view draws the part's own millimetres on the screen. Read from the view's
 * straight pickable edges, whose extent is the 100 mm plate in both views used.
 */
async function drawnAt(page: Page, view: "top" | "section") {
  return page.evaluate((name) => {
    const svg = document.querySelector<SVGSVGElement>(
      '[data-testid="drawing-sheet"]',
    )!;
    const xs: number[] = [];
    const ys: number[] = [];
    document
      .querySelectorAll<SVGRectElement>(
        `[data-testid="drawing-pick-edge"][data-view="${name}"][data-primitive="line"] rect`,
      )
      .forEach((band) => {
        // A band runs along its edge from (x, y + height / 2), turned about there.
        const x = band.x.baseVal.value;
        const y = band.y.baseVal.value + band.height.baseVal.value / 2;
        const turn = /rotate\((\S+)/.exec(band.getAttribute("transform") ?? "");
        const angle = (Number(turn?.[1] ?? 0) * Math.PI) / 180;
        const length = band.width.baseVal.value;
        xs.push(x, x + length * Math.cos(angle));
        ys.push(y, y + length * Math.sin(angle));
      });
    const m = svg.getScreenCTM()!;
    const left = Math.min(...xs);
    return {
      x0: m.a * left + m.e,
      y0: m.d * Math.max(...ys) + m.f,
      perMm: (m.a * (Math.max(...xs) - left)) / 100,
    };
  }, view);
}

type Drawn = Awaited<ReturnType<typeof drawnAt>>;
const px = (d: Drawn, x: number, y: number): [number, number] => [
  d.x0 + x * d.perMm,
  d.y0 - y * d.perMm,
];
const clickAt = async (page: Page, d: Drawn, x: number, y: number) => {
  await page.mouse.move(...px(d, x, y), { steps: 3 });
  await page.mouse.click(...px(d, x, y));
};
const choose = (page: Page, type: string) =>
  page.getByTestId(`dimension-type-${type}`).click();
const value = (page: Page, text: string) =>
  page.locator(
    `[data-testid="drawing-dimension"][data-dimension-value="${text}"]`,
  );
const count = (page: Page, text: string, n: number) =>
  expect(value(page, text)).toHaveCount(n, { timeout: 30_000 });

test("every size of the bracket is dimensioned by mouse, undone, redone and follows an edit", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const account = await seedSession(page);
  const part = await createBracket(page, account.token);

  await page.goto("/drawings");
  await page.getByTestId("create-drawing-name").fill("Benchmark bracket");
  await page.getByTestId("create-drawing-submit").click();
  await page
    .getByTestId("drawing-row")
    .first()
    .getByTestId("drawing-open")
    .click();
  await page.getByTestId("drawing-part-select").selectOption(part.id);
  await page.getByTestId("drawing-size-select").selectOption("A3");
  await page.getByTestId("drawing-autolayout").click();
  await expect(page.getByTestId("drawing-sheet")).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    page.locator('[data-testid="drawing-pick-centre"][data-view="top"]'),
  ).toHaveCount(5, { timeout: 30_000 });
  // A machined plate has no stock to cut, so its sheet has no cut list.
  await expect(page.getByTestId("cut-list-expand")).toHaveCount(0);

  // --- The top view: overall sizes, hole positions, the pattern, the boss. ---
  const top = await drawnAt(page, "top");
  const across = async (
    d: Drawn,
    a: [number, number],
    b: [number, number],
    to: [number, number],
  ) => {
    await clickAt(page, d, ...a);
    await choose(page, "start_edge_to_edge");
    await clickAt(page, d, ...b);
    await choose(page, "edge_to_edge");
    await clickAt(page, d, ...to);
  };
  await across(top, [0, 20], [100, 20], [50, 82]);
  await count(page, "100", 1);
  await across(top, [30, 0], [30, 60], [-30, 30]);
  await count(page, "60", 1);

  const toCentre = async (edge: [number, number], to: [number, number]) => {
    await clickAt(page, top, ...edge);
    await choose(page, "start_edge_to_centre");
    await clickAt(page, top, 10, 50);
    await choose(page, "edge_to_centre");
    await clickAt(page, top, ...to);
  };
  await toCentre([0, 20], [5, 70]);
  await count(page, "10", 1);
  await toCentre([30, 60], [-14, 55]);
  await count(page, "10", 2);

  const centres = async (
    a: [number, number],
    b: [number, number],
    to: [number, number],
  ) => {
    await clickAt(page, top, ...a);
    await clickAt(page, top, ...b);
    await choose(page, "centre_to_centre");
    await clickAt(page, top, ...to);
  };
  await centres([10, 50], [90, 50], [50, 70]);
  await count(page, "80", 1);
  await centres([10, 10], [10, 50], [-14, 30]);
  await count(page, "40", 1);
  // Every vertical value reads from the right of the sheet, whichever end came first.
  for (const angle of await page
    .getByTestId("drawing-dimension-value")
    .evaluateAll((texts) =>
      texts.map((t) => t.parentElement!.getAttribute("transform")!),
    )) {
    expect(angle).toMatch(/^rotate\(-?(0|90)(\.0+)? /);
    expect(angle).not.toMatch(/^rotate\(90/);
  }

  const diag = Math.SQRT1_2;
  await clickAt(page, top, 90 + 4.5 * diag, 10 - 4.5 * diag);
  await choose(page, "hole_callout");
  await clickAt(page, top, 112, -8);
  await count(page, "4X Ø9 THRU", 1);

  // The boss's rim, then the bore's inside it: each by its own curve.
  await clickAt(page, top, 50 - 15 * diag, 30 - 15 * diag);
  await expect(page.getByTestId("dimension-type-diameter")).toBeVisible();
  await expect(page.getByTestId("dimension-type-hole_callout")).toHaveCount(0);
  await choose(page, "diameter");
  await clickAt(page, top, 28, 12);
  await count(page, "Ø30", 1);
  await clickAt(page, top, 50 + 7 * diag, 30 + 7 * diag);
  await choose(page, "hole_callout");
  await clickAt(page, top, 76, 46);
  await count(page, "Ø14 THRU", 1);

  // --- Undo and redo, by button and by keyboard. ---
  await page.getByTestId("undo-button").click();
  await count(page, "Ø14 THRU", 0);
  await count(page, "Ø30", 1);
  await page.getByTestId("redo-button").click();
  await count(page, "Ø14 THRU", 1);
  await page.keyboard.press("Control+z");
  await count(page, "Ø14 THRU", 0);
  await page.keyboard.press("Control+Shift+z");
  await count(page, "Ø14 THRU", 1);
  // The bore is dimensioned on the section instead: take the callout off again.
  await page.keyboard.press("Control+z");
  await count(page, "Ø14 THRU", 0);

  // --- SECTION A-A through the bore: thickness, height, the bore's Ø. ---
  await page.getByTestId("drawing-section-tool").click();
  await expect(page.getByTestId("section-line-tool")).toBeVisible();
  await clickAt(page, top, 50.4, 30.4);
  await page.mouse.move(...px(top, 95, 30.5), { steps: 4 });
  await expect(page.getByTestId("section-line-preview")).toHaveCount(1);
  await page.mouse.click(...px(top, 95, 30.5));
  const section = page.locator(
    '[data-testid="drawing-view"][data-view="section"]',
  );
  await expect(section).toHaveAttribute("data-view-error", "false", {
    timeout: 30_000,
  });
  await expect(section.getByTestId("drawing-hatch")).toHaveCount(1);

  // The section may have re-scaled or moved the views: read where it is drawn now.
  const cut = await drawnAt(page, "section");
  await across(cut, [20, 0], [20, 8], [-12, 4]);
  await count(page, "8", 1);
  await across(cut, [80, 0], [61, 25], [112, 14]);
  await count(page, "25", 1);
  await clickAt(page, cut, 43, 12);
  await choose(page, "diameter");
  await count(page, "Ø14", 1);

  const lost = page.locator(
    '[data-testid="drawing-dimension"][data-dimension-error]',
  );
  await expect(lost).toHaveCount(0);
  await page.mouse.move(20, 980);
  await page.screenshot({ path: `${SHOTS}/bracket-fully-dimensioned.png` });

  // --- The plate goes from 8 to 10 mm: the sheet follows. ---
  await part.setThickness(10);
  await page.getByTestId("drawing-reproject").click();
  await count(page, "10", 3);
  await count(page, "8", 0);
  for (const text of [
    "100",
    "60",
    "80",
    "40",
    "4X Ø9 THRU",
    "Ø30",
    "Ø14",
    "25",
  ]) {
    await count(page, text, 1);
  }
  await expect(lost).toHaveCount(0);

  // --- The print carries every number the sheet shows. ---
  const download = page.waitForEvent("download");
  await clickExport(page, "svg");
  const print = await readFile(await (await download).path(), "utf-8");
  await closeOutput(page);
  for (const text of ["100", "4X Ø9 THRU", "Ø30", "Ø14", "25"]) {
    expect(print).toContain(`>${text}<`);
  }

  // A double-click ON a value never moves it. (The part draws an equal "10" three
  // times; the 25 is the only one of its kind.)
  const reading = value(page, "25").getByTestId("drawing-dimension-value");
  const before = (await reading.boundingBox())!;
  await page.mouse.dblclick(
    before.x + before.width / 2,
    before.y + before.height / 2,
  );
  await page.keyboard.press("Escape");
  expect(await reading.boundingBox()).toEqual(before);
  await page.mouse.move(20, 980);
  await page.screenshot({ path: `${SHOTS}/bracket-after-10mm-edit.png` });
});
