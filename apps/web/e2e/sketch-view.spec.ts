import { mkdirSync } from "node:fs";

import { expect, test, type Page } from "./fixtures";
import { installSceneProbe, waitForCameraRest } from "./invariants";
import { createPartViaApi, SCREENSHOT_DIR, seedSession } from "./support";
import { screenOfOcct } from "./worldScreen";

/**
 * SKETCH-VIEW: a sketch opens square on to its plane, in orthographic, framed
 * on the part, and leaving it gives back the view it was opened from. It used
 * to open in perspective about the plane's origin: a body off the plane was
 * drawn at another scale than the sketch, and a part away from the origin was
 * off the screen.
 */
const X0 = 150;
const X1 = 400;
const Y0 = 60;
const Y1 = 200;
const HEIGHT = 40;

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

async function seedPlate(page: Page) {
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Plate off the origin");
  const headers = { Authorization: `Bearer ${token}` };
  let version = 0;
  const add = async (name: string, feature: object): Promise<string> => {
    const made = await page.request.post(`/api/v1/parts/${part.id}/features`, {
      data: { name, feature, expected_tree_version: version },
      headers,
    });
    expect(made.status(), await made.text()).toBe(201);
    const body = (await made.json()) as {
      feature: { id: string };
      tree_version: number;
    };
    version = body.tree_version;
    return body.feature.id;
  };
  const corners = [
    { x: X0, y: Y0 },
    { x: X1, y: Y0 },
    { x: X1, y: Y1 },
    { x: X0, y: Y1 },
  ];
  const sketch = await add("Sketch1", {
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
  await add("Extrude1", {
    type: "extrude",
    version: 1,
    params: {
      profile: { kind: "feature", feature_id: sketch },
      distance_mm: HEIGHT,
      operation: "add",
    },
  });
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 30_000,
  });
}

test("a sketch opens square on, parallel and framed on the part, and gives the view back", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await installSceneProbe(page);
  await seedPlate(page);
  const viewport = page.getByTestId("viewport");
  await expect(viewport).toHaveAttribute("data-projection", "perspective");
  const before = await waitForCameraRest(page);

  await page.getByTestId("new-sketch").click();
  await page.getByTestId("plane-XY").click();
  await expect(page.getByTestId("sketch-dro")).toBeVisible();
  await expect(viewport).toHaveAttribute("data-projection", "orthographic");
  await waitForCameraRest(page);

  const clear = await page.evaluate(() => {
    const rect = (id: string) =>
      document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
    return {
      top: rect("sketch-strip")?.bottom ?? 0,
      right: window.innerWidth,
      bottom: rect("sketch-dro")?.top ?? window.innerHeight,
    };
  });
  await page.keyboard.press("g"); // raw readings
  for (const [x, y] of [
    [X0, Y0],
    [X1, Y0],
    [X1, Y1],
    [X0, Y1],
  ] as const) {
    // The top of the body and its foot are the same pixel…
    const top = await screenOfOcct(page, [x, y, HEIGHT]);
    const foot = await screenOfOcct(page, [x, y, 0]);
    expect(Math.hypot(top.x - foot.x, top.y - foot.y)).toBeLessThan(0.5);
    // …on screen, clear of the band…
    expect(top.x).toBeGreaterThan(0);
    expect(top.x).toBeLessThan(clear.right);
    expect(top.y).toBeGreaterThan(clear.top);
    expect(top.y).toBeLessThan(900);
    // …and the sketch reads the corner's own coordinates there.
    await page.mouse.move(top.x + 2, top.y);
    await page.mouse.move(top.x, top.y);
    const near = async (id: string, want: number) =>
      expect
        .poll(async () =>
          Math.abs(
            Number.parseFloat(await page.getByTestId(id).innerText()) - want,
          ),
        )
        .toBeLessThan(1);
    await near("dro-x", x);
    await near("dro-y", y);
  }
  if (process.env["UPDATE_SCREENSHOTS"] === "1") {
    const dir = `${SCREENSHOT_DIR}/sketch-view`;
    mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: `${dir}/opens-on-the-part.png` });
  }

  await page.getByTestId("sketch-exit").click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0);
  await expect(viewport).toHaveAttribute("data-projection", "perspective");
  const after = await waitForCameraRest(page);
  after.position.forEach((value, i) =>
    expect(value).toBeCloseTo(before.position[i] as number, 0),
  );
});
