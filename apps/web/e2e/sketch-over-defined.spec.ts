import type { Locator } from "@playwright/test";

import { expect, test, type Page } from "./fixtures";
import { createFeature, evaluateViaApi } from "./partSeed";
import {
  calibratePlane,
  clickPlane,
  enterSketch,
  type PlaneMapper,
} from "./planeMap";
import { createPartViaApi, SCREENSHOT_DIR, seedSession } from "./support";
import { showFeature } from "./partBrowser";

/**
 * SKETCH-OVERDEFINE: a dimension that would over-define the sketch is met with
 * a question at once (make it driven?), as in SolidWorks and Fusion 360, and a
 * sketch that fails names the dimensions that cannot hold together.
 *
 * The shaft is the December benchmark's own: nine lengths round a closed half
 * profile, 30 = 15 + 2.5 + 2.5 + 10 by coincidence, no H on the top line. The
 * solver called that fully defined, and changing 15 to 14 used to fail 13
 * features with "no conflict was diagnosed".
 */

const SHAFT: [number, number][] = [
  [0, 0],
  [30, 0],
  [30, 10],
  [15, 10],
  [15, 50],
  [12.5, 50],
  [12.5, 80],
  [10, 80],
  [10, 108],
  [0, 108.00000314484171],
];

function shaftSketch() {
  const count = SHAFT.length;
  const entities: object[] = [];
  const constraints: object[] = [
    { kind: "fixed", point: { entity: "e1", point: "start" } },
  ];
  SHAFT.forEach(([x0, y0], i) => {
    const [x1, y1] = SHAFT[(i + 1) % count] as [number, number];
    const id = `e${i + 1}`;
    entities.push({
      id,
      kind: "line",
      start: { x: x0, y: y0 },
      end: { x: x1, y: y1 },
    });
    constraints.push({
      kind: "coincident",
      a: { entity: id, point: "end" },
      b: { entity: `e${((i + 1) % count) + 1}`, point: "start" },
    });
    if (id !== "e10") {
      constraints.push({
        kind: "distance",
        entity: id,
        value_mm: Math.round((Math.abs(x1 - x0) + Math.abs(y1 - y0)) * 10) / 10,
      });
    }
    if (id !== "e9") {
      constraints.push({
        kind: y0 === y1 ? "horizontal" : "vertical",
        entity: id,
      });
    }
  });
  return {
    plane: { kind: "datum_plane", plane: "XY" },
    entities,
    constraints,
  };
}

const glyph = (page: Page, text: string): Locator =>
  page.locator('[data-testid^="glyph-"]').filter({ hasText: text });

async function dimension(
  page: Page,
  at: PlaneMapper,
  on: { x: number; y: number },
  value: string,
): Promise<void> {
  await clickPlane(page, at, on);
  await expect(page.getByTestId("selection-readout")).toContainText("1 ent");
  await page.keyboard.press("d");
  const input = page.getByTestId("dimension-input");
  await expect(input).toBeVisible();
  await input.fill(value);
  await input.press("Enter");
  await expect(page.getByTestId("dimension-editor")).toHaveCount(0);
  // The Dimension tool stays armed; the next pick here is a plain selection.
  if ((await page.getByTestId("solve-diagnostic").count()) === 0) {
    await page.keyboard.press("Escape");
  }
}

test.use({ deviceScaleFactor: process.env.UPDATE_SCREENSHOTS ? 2 : 1 });

test.describe("over-defined sketches", () => {
  test.slow();

  test("a redundant dimension asks at once, and Enter makes it driven", async ({
    page,
  }) => {
    const { token } = await seedSession(page);
    const part = await createPartViaApi(page, token, "Over-defined");
    await page.goto(`/parts/${part.id}`);
    await enterSketch(page, "XY");
    const at = await calibratePlane(
      page,
      { x: 700, y: 620 },
      { x: 1000, y: 420 },
    );
    await page.getByTestId("tool-rect").click();
    await clickPlane(page, at, { x: 0, y: 0 });
    await clickPlane(page, at, { x: 40, y: 24 });
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");

    await dimension(page, at, { x: 20, y: 0 }, "40");
    await dimension(page, at, { x: 40, y: 12 }, "24");
    await expect(page.getByTestId("dro-solve")).toHaveText(
      "DOF 0 · CONVERGED",
      { timeout: 30_000 },
    );
    await expect(page.getByTestId("solve-diagnostic")).toHaveCount(0);

    // The top edge is the bottom edge's length already.
    await clickPlane(page, at, { x: 20, y: 24 });
    await page.keyboard.press("d");
    await page.getByTestId("dimension-input").press("Enter");

    const card = page.getByTestId("solve-diagnostic");
    await expect(card).toContainText("Over-constrained", { timeout: 15_000 });
    await expect(card).toContainText("already set by the others");
    await expect(page.getByRole("button", { name: /^Delete/ })).not.toHaveCount(
      0,
    );
    await expect(page.locator("[data-flagged]").first()).toBeVisible();
    const offer = page.getByTestId("over-defined-offer");
    await expect(offer).toHaveText(/Make 40\S* mm driven/);
    await expect(offer).toBeFocused();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/sketch-over-defined/choice.png`,
    });

    await page.keyboard.press("Enter");
    await expect(card).toHaveCount(0);
    await expect(glyph(page, "(40)")).toHaveAttribute("data-driven", "true");
    await expect(page.getByTestId("dro-solve")).toHaveText(
      "DOF 0 · CONVERGED",
      { timeout: 30_000 },
    );
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/sketch-over-defined/driven.png`,
    });
  });

  test("a failed shaft names its five lengths, and one click mends it", async ({
    page,
  }) => {
    const { token } = await seedSession(page);
    const part = await createPartViaApi(page, token, "Turned shaft");
    const sketch = await createFeature(page, token, part.id, {
      name: "Sketch1",
      feature: { type: "sketch", version: 1, params: shaftSketch() },
      expected_tree_version: 0,
    });
    await createFeature(page, token, part.id, {
      name: "Revolve1",
      feature: {
        type: "revolve",
        version: 1,
        params: {
          profile: { kind: "feature", feature_id: sketch.feature.id },
          axis: { kind: "sketch_line", entity: "e10" },
          angle_deg: 360,
          operation: "add",
        },
      },
      expected_tree_version: sketch.tree_version,
    });
    await page.goto(`/parts/${part.id}`);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 60_000,
    });
    await (await showFeature(page, 0)).click({ button: "right" });
    await page.getByTestId("tree-ctx-edit").click();
    await expect(page.getByTestId("sketch-dro")).toBeVisible();
    // Said on opening, without interrupting.
    await expect(page.getByTestId("dro-solve")).toHaveText("OVER-CONSTRAINED", {
      timeout: 30_000,
    });
    await expect(page.getByTestId("solve-diagnostic")).toHaveCount(0);

    await page.getByTestId("sketch-view-fit").click();
    await glyph(page, "15").click();
    const input = page.getByTestId("dimension-input");
    await input.fill("14");
    await input.press("Enter");

    const card = page.getByTestId("solve-diagnostic");
    await expect(card).toContainText("Solve conflict", { timeout: 30_000 });
    for (const size of ["30", "14", "2.5", "10"]) {
      await expect(
        card.getByRole("button", {
          name: new RegExp(`^Make Distance ${size.replace(".", "\\.")}\\S* mm`),
        }),
      ).not.toHaveCount(0);
    }
    // The glyph says what was typed, not the last size that solved.
    await expect(glyph(page, "14")).toHaveAttribute("data-flagged", "true");
    await expect(page.getByText("no conflict was diagnosed")).toHaveCount(0);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/sketch-over-defined/conflict.png`,
    });

    await card
      .getByRole("button", { name: /^Make Distance 10\S* mm driven/ })
      .first()
      .click();
    await expect(card).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 60_000,
    });
    const result = await evaluateViaApi(page, token, part.id);
    expect(result).toEqual(["ok", "ok"]);
  });

  test("a driven dimension still follows in a copy and a .loft import", async ({
    page,
  }) => {
    const { token } = await seedSession(page);
    const headers = { Authorization: `Bearer ${token}` };
    const part = await createPartViaApi(page, token, "Driven shaft");
    const params = shaftSketch();
    const lengthOf = (id: string) =>
      params.constraints.findIndex(
        (c) => "value_mm" in c && "entity" in c && c.entity === id,
      );
    const [flange, step] = [lengthOf("e1"), lengthOf("e9")];
    params.constraints[step] = { ...params.constraints[step], driving: false };
    await createFeature(page, token, part.id, {
      name: "Sketch1",
      feature: { type: "sketch", version: 1, params },
      expected_tree_version: 0,
    });

    const copied = await page.request.post(
      `/api/v1/parts/${part.id}/duplicate`,
      { headers },
    );
    expect(copied.status()).toBe(201);
    const file = await page.request.get(
      `/api/v1/parts/${part.id}/export.loft`,
      { headers },
    );
    expect(file.ok()).toBe(true);
    const imported = await page.request.post("/api/v1/parts/import", {
      headers: { ...headers, "Content-Type": "application/octet-stream" },
      data: await file.body(),
    });
    expect(imported.status(), await imported.text()).toBe(201);
    const importedBody = (await imported.json()) as {
      part: { id: string };
      warnings: unknown[];
    };
    expect(importedBody.warnings).toEqual([]);

    /** The driven length as the solver measures it. */
    const measured = async (id: string) => {
      const response = await page.request.post(`/api/v1/parts/${id}/evaluate`, {
        headers,
      });
      const body = (await response.json()) as {
        features: Array<{
          data: {
            dimensions: Array<{
              constraint_index: number;
              driving: boolean;
              value_mm: number;
            }>;
          };
        }>;
      };
      const readout = body.features[0]?.data.dimensions.find(
        (d) => d.constraint_index === step,
      );
      expect(readout?.driving).toBe(false);
      return readout?.value_mm;
    };

    const copy = (await copied.json()) as { id: string };
    // The original last: an edit to a copy must not have reached it.
    for (const id of [copy.id, importedBody.part.id, part.id]) {
      expect(await measured(id)).toBeCloseTo(10, 6);
      const listed = await page.request.get(`/api/v1/parts/${id}/features`, {
        headers,
      });
      const tree = (await listed.json()) as {
        tree_version: number;
        features: Array<{
          id: string;
          feature: { params: { constraints: object[] } };
        }>;
      };
      const row = tree.features[0]!;
      const stored = row.feature.params.constraints;
      expect(stored[step]).toMatchObject({ driving: false });
      stored[flange] = { ...stored[flange], value_mm: 33 };
      const edited = await page.request.patch(
        `/api/v1/parts/${id}/features/${row.id}`,
        {
          headers,
          data: {
            feature: row.feature,
            expected_tree_version: tree.tree_version,
          },
        },
      );
      expect(edited.ok(), await edited.text()).toBe(true);
      // 33 - 15 - 2.5 - 2.5
      expect(await measured(id)).toBeCloseTo(13, 6);
    }
  });
});
