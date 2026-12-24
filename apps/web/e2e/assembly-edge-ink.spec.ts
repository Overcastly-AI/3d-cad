/**
 * A COMPONENT'S EDGES ARE THE PART'S EDGES (benchmark 2026-12b, gap 14): dark
 * and wide enough that a bolt end flush in a plate is seen. The end of a pin
 * sunk level with a solid plate is the worst case: same plane, same steel, so
 * the rim's ink is the only thing that shows it. Read off the painted pixels,
 * for the pin itself, for a pattern's copy and for a pin imported from STEP.
 */
import { expect, test, type Page } from "./fixtures";
import { waitForSolved } from "./assemblyFlow";
import {
  cameraPose,
  installSceneProbe,
  waitForCameraStill,
} from "./invariants";
import {
  assemblyViaApi,
  circles,
  partViaApi,
  rectangle,
  solidViaApi,
} from "./patternFlow";
import { seedSession, waitForFrames } from "./support";

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

/** Where the founder's picture goes, with UPDATE_SCREENSHOTS=1. */
const SHOT = process.env["INK_SHOT"] ?? "";
const PIN_RADIUS = 3;
const TOP = 8;

/**
 * The share of the rim about kernel (x, y, TOP) that is painted in dark ink,
 * by projecting 120 points of it with the live camera and looking within two
 * device pixels of each.
 */
function rimInk(page: Page, x: number, y: number): Promise<number> {
  return page.evaluate(
    ({ x, y, r, top }) => {
      interface Matrix {
        elements: number[];
      }
      const w = window as unknown as {
        __loftSceneOrder: string[];
        __loftCameras: Record<
          string,
          { projectionMatrix: Matrix; matrixWorldInverse: Matrix }
        >;
      };
      const canvas = document.querySelector<HTMLCanvasElement>(
        '[data-testid="viewport"] canvas',
      );
      // The model's scene is the first made; the view cube's comes after it.
      const camera = w.__loftSceneOrder
        .map((id) => w.__loftCameras[id])
        .filter((c) => c !== undefined)[0];
      if (canvas === null || camera === undefined) return -1;
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const ctx = copy.getContext("2d");
      if (ctx === null) return -1;
      ctx.drawImage(canvas, 0, 0);
      const apply = (m: Matrix, v: number[]) =>
        [0, 1, 2, 3].map((row) =>
          v.reduce(
            (sum, n, col) => sum + (m.elements[col * 4 + row] ?? 0) * n,
            0,
          ),
        );
      let inked = 0;
      const samples = 120;
      for (let i = 0; i < samples; i += 1) {
        const t = (i / samples) * 2 * Math.PI;
        // Kernel (x, y, z) is scene (x, z, -y).
        const scene = [x + r * Math.cos(t), top, -(y + r * Math.sin(t)), 1];
        const clip = apply(
          camera.projectionMatrix,
          apply(camera.matrixWorldInverse, scene),
        );
        const cw = clip[3] ?? 1;
        const px = Math.round((((clip[0] ?? 0) / cw + 1) / 2) * canvas.width);
        const py = Math.round(((1 - (clip[1] ?? 0) / cw) / 2) * canvas.height);
        const { data } = ctx.getImageData(px - 2, py - 2, 5, 5);
        for (let p = 0; p < data.length; p += 4) {
          if (
            Math.max(data[p] ?? 255, data[p + 1] ?? 255, data[p + 2] ?? 255) <
            70
          ) {
            inked += 1;
            break;
          }
        }
      }
      return inked / samples;
    },
    { x, y, r: PIN_RADIUS, top: TOP },
  );
}

test("a flush pin end is outlined in dark ink: the pin, its copies and an import", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await installSceneProbe(page);
  const { token } = await seedSession(page);
  const headers = { Authorization: `Bearer ${token}` };
  const plate = await partViaApi(
    page,
    token,
    "Plate",
    rectangle(0, 0, 80, 40),
    TOP,
  );
  const pin = await partViaApi(
    page,
    token,
    "Pin",
    circles(PIN_RADIUS, [{ x: 0, y: 0 }]),
    TOP,
  );
  const step = await page.request.post(
    `/api/v1/parts/${pin}/export?format=step`,
    {
      headers,
    },
  );
  expect(step.ok(), await step.text()).toBe(true);
  const bought = await solidViaApi(page, token, "Bought pin", []);
  const upload = await page.request.post(
    `/api/v1/parts/${bought}/features/import?expected_tree_version=0`,
    {
      data: await step.body(),
      headers: { ...headers, "Content-Type": "application/octet-stream" },
    },
  );
  expect(upload.ok(), await upload.text()).toBe(true);

  const { id, ids } = await assemblyViaApi(page, token, "Flush pins", [
    { ref: plate, name: "Plate <1>", at: [0, 0, 0], grounded: true },
    { ref: pin, name: "Pin <1>", at: [15, 12, 0], grounded: true },
    { ref: bought, name: "Bought pin <1>", at: [15, 28, 0], grounded: true },
  ]);
  const pattern = await page.request.post(`/api/v1/assemblies/${id}/patterns`, {
    headers,
    data: {
      expected_version: 3,
      pattern: {
        type: "linear",
        seed_instance_ids: [ids[1], ids[2]],
        direction: { kind: "origin_axis", axis: "x" },
        count: 3,
        spacing_mm: 22,
      },
    },
  });
  expect(pattern.ok(), await pattern.text()).toBe(true);

  await page.goto(`/assemblies/${id}`);
  await waitForSolved(page);
  await page.getByTestId("view-top").click();
  await waitForCameraStill(page);
  await cameraPose(page);
  await waitForFrames(page, 3);
  if (SHOT !== "") await page.screenshot({ path: SHOT });

  for (const [what, x, y] of [
    ["the pin", 15, 12],
    ["its first copy", 37, 12],
    ["its second copy", 59, 12],
    ["the imported pin", 15, 28],
    ["the import's copy", 59, 28],
  ] as const) {
    await expect
      .poll(() => rimInk(page, x, y), { message: what })
      .toBeGreaterThan(0.95);
  }
  // Steel with no edge on it is not ink, so the reading can fail.
  expect(await rimInk(page, 26, 20)).toBeLessThan(0.05);
});
