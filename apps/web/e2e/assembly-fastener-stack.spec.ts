import { waitForSolved } from "./assemblyFlow";
import {
  type Graph,
  billed,
  drill,
  get,
  heights,
  insert,
  openInSection,
  pickRim,
  plate,
  previewed,
  stackParts,
} from "./fastenerFlow";
import { expect, test, type Page } from "./fixtures";
import { installSceneProbe } from "./invariants";
import { SCREENSHOT_DIR, seedSession } from "./support";

/**
 * FASTENER-STACKS, end to end: one command bolts a cover to a base through
 * every hole of its pattern.
 *
 *  1. One rim, a washer under the head, a washer and nut below, "every hole":
 *     16 fasteners previewed, the length worked out from the measured grip,
 *     nothing clashing.
 *  2. OK: one undo step, one pattern of the whole stack, the right parts list.
 *  3. The cover is made thicker: head, washers and nuts are still seated.
 *  4. Into a tapped block no nut is offered, and the length comes from the
 *     thread.
 */

test.use({ deviceScaleFactor: process.env.UPDATE_SCREENSHOTS ? 2 : 1 });

const SHOTS = `${SCREENSHOT_DIR}/fastener-stacks`;
const FOUR = [
  [12, 12],
  [68, 12],
  [12, 38],
  [68, 38],
];
const SIZE = { width: 80, height: 50 };

test("bolts two plates together at every hole in one command", async ({
  page,
}) => {
  test.setTimeout(480_000);
  await installSceneProbe(page);
  const { token } = await seedSession(page);
  const base = await plate(page, token, "Base plate", {
    ...SIZE,
    holes: FOUR,
    thickness: 12,
    direction: "reverse",
  });
  const cover = await plate(page, token, "Cover plate", {
    ...SIZE,
    holes: FOUR,
    thickness: 8,
  });
  // They meet at z = 0, so a thicker cover grows up and a thicker base down.
  const { assemblyId, ids } = await stackParts(page, token, "Bolted joint", [
    { ref: base, name: "Base plate <1>", z: 0 },
    { ref: cover, name: "Cover plate <1>", z: 0 },
  ]);
  const coverId = ids[1] as string;
  await page.goto(`/assemblies/${assemblyId}`);
  await waitForSolved(page);

  // ——— 1. One rim, the whole stack, every hole ————————————————————————
  await page.getByTestId("insert-fastener").click();
  await pickRim(page, coverId, 12, 8, 12);
  await previewed(page, 1);
  await page.getByTestId("fastener-head-washer").selectOption("washer");
  await page.getByTestId("fastener-far-stack").selectOption("washer_nut");
  await previewed(page, 4);
  await page.getByTestId("fastener-every-hole").check();
  await previewed(page, 16);
  // 1.6 + 20 + 1.6 + 5.2 + one pitch = 29.4, so 30 and 1.6 to spare.
  await expect(page.getByTestId("fastener-designation")).toHaveText(
    "4 × ISO 4762 M6 x 30",
  );
  await expect(page.getByTestId("fastener-stack-designations")).toHaveText(
    "each with 2 × ISO 7089 M6, ISO 4032 M6",
  );
  await expect(page.getByTestId("fastener-length-note")).toContainText("1.6");
  await expect(page.getByTestId("fastener-clash")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/stack-preview.png` });

  // Too short a screw says what it needs, before OK.
  await page.getByTestId("fastener-length").selectOption("25");
  await expect(page.getByTestId("fastener-length-note")).toHaveAttribute(
    "data-short",
    "true",
  );
  await page.getByTestId("fastener-length").selectOption("auto");
  await previewed(page, 16);

  // ——— 2. One write, one undo step, one pattern ——————————————————————
  await insert(page, 6);
  const graph = await get<Graph>(
    page,
    token,
    `/api/v1/assemblies/${assemblyId}`,
  );
  expect(graph.mates.map(({ mate }) => mate.fastener?.role)).toEqual([
    "screw",
    "head_washer",
    "nut_washer",
    "nut",
  ]);
  expect(graph.patterns).toHaveLength(1);
  expect(graph.patterns[0]?.pattern.seed_instance_ids).toEqual(
    graph.instances.slice(2).map((i) => i.id),
  );
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("instance-row")).toHaveCount(2, {
    timeout: 30_000,
  });
  await waitForSolved(page);
  await page.keyboard.press("Control+Shift+z");
  await expect(page.getByTestId("instance-row")).toHaveCount(6, {
    timeout: 30_000,
  });
  await waitForSolved(page);

  await page.getByTestId("check-interference").click();
  await expect(page.getByTestId("engagement-row")).toHaveCount(4, {
    timeout: 30_000,
  });
  await expect(page.getByTestId("clash-empty")).toBeVisible();
  await billed(page, {
    "ISO 4762 M6 x 30": 4,
    "ISO 7089 M6": 8,
    "ISO 4032 M6": 4,
  });
  await page.screenshot({ path: `${SHOTS}/bolted-parts-list.png` });

  // ——— 3. The plates change; the stack stays on them ——————————————————
  const four = (z: number) => [z, z, z, z];
  expect(await heights(page, token, assemblyId)).toEqual({
    "Base plate <1>": [0],
    "Cover plate <1>": [0],
    "ISO 4762 M6 x 30 <1>": four(9.6),
    "ISO 7089 M6 <1>": four(8),
    "ISO 7089 M6 <2>": four(-12),
    "ISO 4032 M6 <1>": four(-13.6),
  });
  await thicken(page, token, cover, 9);
  await thicken(page, token, base, 13, "reverse");
  expect(await heights(page, token, assemblyId)).toEqual({
    "Base plate <1>": [0],
    "Cover plate <1>": [0],
    "ISO 4762 M6 x 30 <1>": four(10.6),
    "ISO 7089 M6 <1>": four(9),
    "ISO 7089 M6 <2>": four(-13),
    "ISO 4032 M6 <1>": four(-14.6),
  });

  // Cut through the two bolts at y = 12.
  await openInSection(
    page,
    token,
    assemblyId,
    -12,
    `${SHOTS}/bolted-joint-section.png`,
  );
});

/** Give a plate's one extrude another depth (and direction). */
async function thicken(
  page: Page,
  token: string,
  partId: string,
  distance: number,
  direction = "normal",
) {
  const tree = await get<{
    tree_version: number;
    features: { id: string; feature: { type: string; params: object } }[];
  }>(page, token, `/api/v1/parts/${partId}/features`);
  const extrude = tree.features.find((f) => f.feature.type === "extrude");
  if (extrude === undefined) throw new Error("no extrude");
  const response = await page.request.patch(
    `/api/v1/parts/${partId}/features/${extrude.id}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        expected_tree_version: tree.tree_version,
        feature: {
          ...extrude.feature,
          params: {
            ...extrude.feature.params,
            distance_mm: distance,
            direction,
          },
        },
      },
    },
  );
  expect(response.ok(), await response.text()).toBe(true);
}

test("screws into a tapped block with a length from its thread", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await installSceneProbe(page);
  const { token } = await seedSession(page);
  const block = await plate(page, token, "Block", {
    ...SIZE,
    holes: [],
    thickness: 30,
  });
  const top = { x: 40, y: 25, z: 30 };
  await drill(page, token, block, top, 4000, [
    {
      at: [12, 12],
      diameter: 5,
      params: {
        depth: { kind: "blind", depth_mm: 12 },
        thread: {
          standard: "iso_metric",
          nominal_diameter_mm: 6,
          pitch_mm: 1,
        },
      },
    },
  ]);
  const cover = await plate(page, token, "Cover", {
    ...SIZE,
    holes: FOUR,
    thickness: 8,
  });
  const { assemblyId, ids } = await stackParts(page, token, "Tapped joint", [
    { ref: block, name: "Block <1>", z: 0 },
    { ref: cover, name: "Cover <1>", z: 30 },
  ]);
  await page.goto(`/assemblies/${assemblyId}`);
  await waitForSolved(page);
  await page.getByTestId("insert-fastener").click();
  await page.getByTestId("fastener-head-washer").selectOption("washer");
  await page.getByTestId("fastener-far-stack").selectOption("washer_nut");
  await pickRim(page, ids[1] as string, 12, 8, 12);
  await previewed(page, 2);
  await expect(page.getByTestId("fastener-no-nut")).toContainText("tapped");
  // 1.6 + 8 + one diameter = 15.6, and the thread ends at 21.6.
  await expect(page.getByTestId("fastener-designation")).toHaveText(
    "ISO 4762 M6 x 16",
  );
  await expect(page.getByTestId("fastener-clash")).toHaveCount(0);
  await insert(page, 4);
  await page.getByTestId("check-interference").click();
  await expect(page.getByTestId("engagement-row")).toHaveCount(1, {
    timeout: 30_000,
  });
  await expect(page.getByTestId("clash-empty")).toBeVisible();
});
