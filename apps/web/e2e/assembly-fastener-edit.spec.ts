import { waitForSolved } from "./assemblyFlow";
import {
  billed,
  get,
  type Graph,
  heights,
  plate,
  post,
  previewed,
  stackParts,
} from "./fastenerFlow";
import { expect, type Page, test } from "./fixtures";
import { installSceneProbe } from "./invariants";
import { SCREENSHOT_DIR, seedSession } from "./support";

/**
 * FASTENER-RESIZE, end to end: M5 stacks were put in M6 holes, five of them in
 * two groups. Editing one asks whether to change it alone or all like it; the
 * instances, the pattern, the drawing and the parts list stay.
 */

test.use({ deviceScaleFactor: process.env.UPDATE_SCREENSHOTS ? 2 : 1 });

const SHOTS = `${SCREENSHOT_DIR}/fastener-stacks`;
const FOUR = [
  [12, 12],
  [68, 12],
  [12, 38],
  [68, 38],
];
const MIDDLE = [40, 25];

const rim = (instance: string, [x = 0, y = 0]: number[], z: number) => {
  const seam = { x: x + 3.3, y, z };
  return {
    instance_id: instance,
    kind: "circle_centre",
    signature: {
      curve: "circle",
      end_a: seam,
      end_b: seam,
      midpoint: { x: x - 3.3, y, z },
      length_mm: 2 * Math.PI * 3.3,
    },
  };
};

test("changes placed stacks in place, one or all like it", async ({ page }) => {
  test.setTimeout(480_000);
  await installSceneProbe(page);
  const { token } = await seedSession(page);
  const holes = [...FOUR, MIDDLE];
  const size = { width: 80, height: 50, holes };
  const base = await plate(page, token, "Base", {
    ...size,
    thickness: 12,
    direction: "reverse",
  });
  const cover = await plate(page, token, "Cover", { ...size, thickness: 8 });
  const { assemblyId, ids } = await stackParts(page, token, "Wrong size", [
    { ref: base, name: "Base <1>", z: 0 },
    { ref: cover, name: "Cover <1>", z: 0 },
  ]);
  const [baseId = "", coverId = ""] = ids;
  const stackAt = (at: number[]) => ({
    origin: rim(coverId, at, 8),
    far: rim(baseId, at, -12),
  });
  await post(page, token, `/api/v1/assemblies/${assemblyId}/fasteners`, {
    expected_version: 2,
    fastener: { kind: "socket_head_cap_screw", size: "m5", length_mm: 30 },
    stack: { head_washer: true, nut: true, nut_washer: true },
    holes: [stackAt([12, 12]), stackAt([40, 25])],
  });
  const read = () =>
    get<Graph>(page, token, `/api/v1/assemblies/${assemblyId}`);
  const placed = await read();
  const [first = "", , , , second = ""] = placed.instances
    .slice(2)
    .map((row) => row.id);
  // The first stack stands for the row of holes at y = 12 too.
  await post(page, token, `/api/v1/assemblies/${assemblyId}/patterns`, {
    expected_version: 3,
    pattern: {
      type: "linear",
      seed_instance_ids: placed.instances.slice(2, 6).map((row) => row.id),
      direction: {
        kind: "edge",
        instance_id: coverId,
        signature: {
          curve: "line",
          end_a: { x: 0, y: 0, z: 0 },
          end_b: { x: 80, y: 0, z: 0 },
          midpoint: { x: 40, y: 0, z: 0 },
          length_mm: 80,
        },
      },
      count: 2,
      spacing_mm: 56,
    },
  });
  const before = await read();
  await page.goto(`/assemblies/${assemblyId}`);
  await waitForSolved(page);
  await billed(page, {
    "ISO 4762 M5 x 30": 3,
    "ISO 7089 M5": 6,
    "ISO 4032 M5": 3,
  });

  // ——— All like it: the size the hole says ——————————————————————————————
  await page.getByTestId(`instance-edit-fastener-${first}`).click();
  const dialog = page.getByTestId("fastener-dialog");
  await expect(page.getByTestId("fastener-designation")).toHaveText(
    "2 × ISO 4762 M5 x 30",
  );
  await expect(page.getByTestId("fastener-ok")).toBeDisabled();
  await expect(page.getByTestId("fastener-copies-note")).toBeVisible();
  await page.getByTestId("fastener-scope-identical").click();
  await page.getByTestId("fastener-size").selectOption("auto");
  await previewed(page, 12);
  await expect(page.getByTestId("fastener-designation")).toHaveText(
    "3 × ISO 4762 M6 x 30",
  );
  await expect(page.getByTestId("fastener-clash")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/edit-all-like-it.png` });
  await page.getByTestId("fastener-ok").click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await waitForSolved(page);
  await billed(page, {
    "ISO 4762 M6 x 30": 3,
    "ISO 7089 M6": 6,
    "ISO 4032 M6": 3,
  });
  const resized = await read();
  const idsOf = (graph: Graph) => graph.instances.map((row) => row.id);
  expect(idsOf(resized)).toEqual(idsOf(before));
  expect(resized.patterns).toEqual(before.patterns);

  // ——— This one: another type, longer, no washer under the head ——————————
  await page.getByTestId(`instance-edit-fastener-${first}`).click();
  await page.getByTestId("fastener-kind-hex_bolt").click();
  await page.getByTestId("fastener-head-washer").selectOption("none");
  await previewed(page, 6);
  await page.getByTestId("fastener-length").selectOption("40");
  await expect(page.getByTestId("fastener-designation")).toHaveText(
    "2 × ISO 4017 M6 x 40",
    { timeout: 20_000 },
  );
  await expect(page.getByTestId("fastener-length-note")).toContainText("13.2");
  await previewed(page, 6);
  await page.getByTestId("fastener-ok").click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await waitForSolved(page);
  await billed(page, {
    "ISO 4017 M6 x 40": 2,
    "ISO 4762 M6 x 30": 1,
    "ISO 7089 M6": 4,
    "ISO 4032 M6": 3,
  });
  await page.screenshot({ path: `${SHOTS}/resized-fastener.png` });
  const changed = await read();
  expect(changed.instances.map((row) => row.id)).toContain(first);
  expect(changed.instances.map((row) => row.id)).toContain(second);
  const at = await heights(page, token, assemblyId);
  expect(at["ISO 4017 M6 x 40 <1>"]).toEqual([8, 8]);
  expect(at["ISO 4762 M6 x 30 <1>"]).toEqual([9.6]);

  // ——— One undo step ————————————————————————————————————————————————————
  await undo(page);
  await billed(page, { "ISO 4762 M6 x 30": 3, "ISO 7089 M6": 6 });
});

async function undo(page: Page) {
  await page.keyboard.press("Control+z");
  await waitForSolved(page);
}
