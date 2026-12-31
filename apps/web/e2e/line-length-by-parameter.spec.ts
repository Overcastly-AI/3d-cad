import { expect, test } from "./fixtures";

import { calibratePlane, enterSketch } from "./planeMap";
import { createPartViaApi, seedSession } from "./support";

/**
 * BENCH-3, ladder part 2c: `H-26` typed for a line's length, with H = 50.
 *
 * Mid-chain, plain letters are tool shortcuts. The H went to the Horizontal
 * constraint, the minus was dropped, and the line came out 26 long instead of
 * 24 with nothing said. A capital now starts the value, and a minus with
 * nothing before it is refused, not read as a positive length.
 */
test("a line's length takes a parameter's name first, and never drops a minus", async ({
  page,
}) => {
  test.slow();
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Line by name");
  const headers = { Authorization: `Bearer ${token}` };
  const url = `/api/v1/parts/${part.id}`;
  const table = await page.request.get(`${url}/parameters`, { headers });
  const { tree_version } = (await table.json()) as { tree_version: number };
  const put = await page.request.put(`${url}/parameters`, {
    headers,
    data: {
      expected_tree_version: tree_version,
      // L and W are tool shortcuts as well (Line, Point).
      parameters: ["H", "L", "W"].map((name) => ({
        id: crypto.randomUUID(),
        name,
        expression: "50",
        unit: "length",
        comment: "",
      })),
    },
  });
  expect(put.ok(), await put.text()).toBe(true);

  await page.goto(`/parts/${part.id}`);
  await enterSketch(page, "XY");
  const at = await calibratePlane(
    page,
    { x: 700, y: 600 },
    { x: 1000, y: 400 },
  );
  const toward = async (x: number, y: number) => {
    const s = at({ x, y });
    await page.mouse.move(s.x + 2, s.y);
    await page.mouse.move(s.x, s.y);
  };
  const keys = async (text: string) => {
    for (const key of text) await page.keyboard.press(key);
  };
  const line = page.getByTestId("tool-line");

  await page.keyboard.press("l");
  await toward(20, 10);
  // The first point is X / Y, and takes a name first too.
  await keys("L-40");
  await page.keyboard.press("Tab");
  await keys("W-50");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("point-entry")).toHaveCount(0);

  await toward(10, 20);
  await keys("H-26");
  await page.keyboard.press("Tab");
  await keys("90");
  await page.keyboard.press("Enter");
  await expect(line).toHaveAttribute("aria-pressed", "true");

  // A lost letter leaves `-26`: refused in words, never 26 long.
  await toward(20, 24);
  await keys("h-26");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("draw-dimensions-error")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0);
  const features = await page.request.get(`${url}/features`, { headers });
  const body = (await features.json()) as {
    features: Array<{
      feature: {
        params: {
          entities: Array<{
            kind: string;
            start?: { x: number; y: number };
            end?: { x: number; y: number };
          }>;
        };
      };
    }>;
  };
  const lines = (body.features[0]?.feature.params.entities ?? []).filter(
    (e) => e.kind === "line",
  );
  expect(lines, JSON.stringify(lines)).toHaveLength(1);
  const [only] = lines;
  expect(only?.start?.x).toBeCloseTo(10, 6);
  expect(only?.end?.x).toBeCloseTo(10, 6);
  expect(only?.end?.y).toBeCloseTo(24, 6);
});
