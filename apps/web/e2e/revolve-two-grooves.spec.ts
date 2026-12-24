import { expect, test } from "./fixtures";
import { calibratePlane, clickPlane, enterSketch } from "./planeMap";
import { createPartViaApi, seedSession } from "./support";

/**
 * REVOLVE-MULTI-PROFILE: two grooves turned into a shaft by ONE revolve, both
 * sections in one sketch, as Extrude already takes and as Fusion, SolidWorks
 * and Onshape do. It used to be refused as "not a closed region".
 */
const R = 15;
const LENGTH = 60;
/** x from, x to, floor radius; each is drawn past the surface. */
const GROOVES = [
  [10, 14, 12],
  [40, 46, 11],
] as const;

test.use({ viewport: { width: 1280, height: 800 } });

test("two grooves in one sketch are cut by one revolve", async ({ page }) => {
  test.setTimeout(150_000);
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Grooved shaft");
  const headers = { Authorization: `Bearer ${token}` };
  const add = async (version: number, name: string, feature: object) => {
    const made = await page.request.post(`/api/v1/parts/${part.id}/features`, {
      data: { name, feature, expected_tree_version: version },
      headers,
    });
    expect(made.status(), await made.text()).toBe(201);
    return (await made.json()) as {
      feature: { id: string };
      tree_version: number;
    };
  };
  const corners = [
    { x: 0, y: 0 },
    { x: LENGTH, y: 0 },
    { x: LENGTH, y: R },
    { x: 0, y: R },
  ];
  const sketch = await add(0, "Sketch1", {
    type: "sketch",
    version: 1,
    params: {
      plane: { kind: "datum_plane", plane: "XY" },
      entities: corners.map((start, i) => ({
        id: `e${i + 1}`,
        kind: "line",
        start,
        end: corners[(i + 1) % 4],
      })),
      constraints: [],
    },
  });
  await add(sketch.tree_version, "Shaft", {
    type: "revolve",
    version: 1,
    params: {
      profile: { kind: "feature", feature_id: sketch.feature.id },
      axis: { kind: "origin_axis", axis: "X" },
      operation: "add",
    },
  });

  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 30_000,
  });
  await enterSketch(page, "XY");
  const at = await calibratePlane(page, { x: 560, y: 520 }, { x: 760, y: 360 });
  await page.keyboard.press("r");
  for (const [from, to, floor] of GROOVES) {
    await clickPlane(page, at, { x: from, y: floor });
    await clickPlane(page, at, { x: to, y: R + 3 });
  }
  await expect(page.getByTestId("sketch-save")).toContainText("8 entities");
  await page.keyboard.press("Escape");
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0);

  await page.getByTestId("new-revolve").click();
  await expect(page.getByTestId("revolve-editor")).toBeVisible();
  await page.getByTestId("revolve-axis").selectOption("origin:X");
  await page.getByTestId("revolve-op-cut").click();
  await page.getByTestId("revolve-submit").click();
  await expect(page.getByTestId("revolve-editor")).toHaveCount(0);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 30_000,
  });

  const evaluated = await page.request.post(
    `/api/v1/parts/${part.id}/evaluate`,
    { data: {}, headers },
  );
  const body = (await evaluated.json()) as {
    features: { status: string }[];
    properties: { volume: number };
  };
  expect(body.features.map((f) => f.status)).toEqual(["ok", "ok", "ok", "ok"]);
  const removed = GROOVES.reduce(
    (sum, [from, to, floor]) => sum + (R * R - floor * floor) * (to - from),
    0,
  );
  expect(body.properties.volume).toBeCloseTo(
    Math.PI * (R * R * LENGTH - removed),
    4,
  );
});
