import { expect, test, type Page } from "./fixtures";
import {
  cameraPose,
  installSceneProbe,
  waitForCameraStill,
} from "./invariants";
import { createFeature, rectangleSketch } from "./partSeed";
import { createPartViaApi, seedSession } from "./support";
import { pressTool } from "./tools";
import { screenOfOcct } from "./worldScreen";

/**
 * A fit leaves room for a tool's card, which is wider than the panel it opens
 * over: opening a tool neither moves the view nor covers the model.
 */
type Size = readonly [number, number, number];
const PLATE: Size = [150, 80, 8];

async function corners(page: Page, [w, d, h]: Size) {
  const at: { x: number; y: number }[] = [];
  for (const x of [0, w])
    for (const y of [0, d])
      for (const z of [0, h]) at.push(await screenOfOcct(page, [x, y, z]));
  return at;
}

async function sides(page: Page, size: Size) {
  const xs = (await corners(page, size)).map(({ x }) => x);
  return { left: Math.min(...xs), right: Math.max(...xs) };
}

type Pose = Awaited<ReturnType<typeof cameraPose>>;

/** The camera is where it was, but for the last digits of its arithmetic. */
async function stays(page: Page, was: Pose, when: string) {
  const now = await cameraPose(page);
  for (const part of ["position", "direction", "up"] as const)
    for (const axis of [0, 1, 2] as const)
      expect(now[part][axis], when).toBeCloseTo(was[part][axis], 6);
}

async function open(page: Page, size: Size) {
  await installSceneProbe(page);
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Plate");
  const sketch = await createFeature(page, token, part.id, {
    name: "Sketch1",
    feature: {
      type: "sketch",
      version: 1,
      params: rectangleSketch(0, 0, size[0], size[1]),
    },
    expected_tree_version: 0,
  });
  await createFeature(page, token, part.id, {
    name: "Extrude1",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketch.feature.id },
        distance_mm: size[2],
        operation: "add",
        direction: "normal",
      },
    },
    expected_tree_version: sketch.tree_version,
  });
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("viewport")).toHaveAttribute(
    "data-total-faces",
    "6",
    { timeout: 60_000 },
  );
  await waitForCameraStill(page);
}

for (const [width, height] of [
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const) {
  test(`at ${width}, a tool's card opens beside the model in every fitted view`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height });
    await open(page, PLATE);
    const views = {
      opened: async () => {},
      fit: () => page.getByTestId("view-fit").click(),
      iso: () => page.getByTestId("view-iso").click(),
      front: () => page.getByTestId("view-front").click(),
      top: () => page.getByTestId("view-top").click(),
      right: () => page.getByTestId("view-right").click(),
      home: () => page.getByTestId("view-home").click(),
      cube: async () => {
        const cube = (await page.getByTestId("view-cube").boundingBox())!;
        await page.mouse.click(
          cube.x + cube.width * 0.34,
          cube.y + cube.height * 0.62,
        );
        await expect(page.getByTestId("viewport")).toHaveAttribute(
          "data-view",
          "direction",
        );
      },
      // The other lens is fitted afresh too.
      "cube in perspective": () => page.getByTestId("view-projection").click(),
    };
    for (const [name, go] of Object.entries(views)) {
      await go();
      await page.waitForTimeout(100);
      await waitForCameraStill(page);
      const pose = await cameraPose(page);
      const model = await sides(page, PLATE);
      for (const [tool, side] of [
        ["new-shell", "left"],
        ["new-fillet", "right"],
      ] as const) {
        await pressTool(page, tool);
        const card = page.locator("[data-editor-card]");
        await expect(card).toBeVisible();
        await page.waitForTimeout(400);
        await stays(page, pose, `${name}, ${tool} open`);
        const at = (await card.boundingBox())!;
        const covered =
          side === "left" ? at.x + at.width - model.left : model.right - at.x;
        // A wide part at these widths cannot be clear of both: on the right,
        // never by more than the card is wider than the panel it is over.
        expect(covered, `${name}: ${side} card`).toBeLessThanOrEqual(
          side === "left" ? 0 : 56,
        );
        await page.getByTestId("in-command-cancel").click();
        await expect(card).toHaveCount(0);
      }
      await stays(page, pose, `${name}, tools shut again`);
    }
  });
}

/** How bright the 3D view is at a point of the page, 0 to 255. */
const brightness = (page: Page, at: { x: number; y: number }) =>
  page.evaluate(({ x, y }) => {
    const view = document.querySelector<HTMLCanvasElement>(
      '[data-testid="viewport"] canvas',
    )!;
    const box = view.getBoundingClientRect();
    const copy = document.createElement("canvas");
    copy.width = copy.height = 1;
    const ink = copy.getContext("2d")!;
    const scale = view.width / box.width;
    ink.drawImage(
      view,
      (x - box.left) * scale,
      (y - box.top) * scale,
      1,
      1,
      0,
      0,
      1,
      1,
    );
    const [r = 0, g = 0, b = 0] = ink.getImageData(0, 0, 1, 1).data;
    return (r + g + b) / 3;
  }, at);

test.describe("a long part seen along its length", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  for (const size of [
    [300, 25, 25],
    [2000, 5, 5],
  ] as const)
    test(`${size.join(" x ")} stays in the view when the lens changes`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await open(page, size);
      const viewport = page.getByTestId("viewport");
      const frame = (await viewport.boundingBox())!;
      const whole = async (when: string) => {
        await page.waitForTimeout(100);
        await waitForCameraStill(page);
        for (const { x, y } of await corners(page, size)) {
          expect(x, when).toBeGreaterThanOrEqual(frame.x);
          expect(x, when).toBeLessThanOrEqual(frame.x + frame.width);
          expect(y, when).toBeGreaterThanOrEqual(frame.y);
          expect(y, when).toBeLessThanOrEqual(frame.y + frame.height);
        }
        // Its end is drawn, not cut away by the near plane.
        const end = await screenOfOcct(page, [
          size[0],
          size[1] * 0.3,
          size[2] * 0.3,
        ]);
        expect(await brightness(page, end), when).toBeGreaterThan(90);
      };
      await page.getByTestId("view-right").click();
      await expect(viewport).toHaveAttribute("data-view", "right");
      await whole("from the right");
      await page.getByTestId("view-projection").click();
      await expect(viewport).toHaveAttribute("data-projection", "perspective");
      await whole("in perspective");
      await page.getByTestId("view-fit").click();
      await whole("fitted again");
    });
});
