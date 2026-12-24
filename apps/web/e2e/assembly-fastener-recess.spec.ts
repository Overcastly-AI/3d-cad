import { waitForSolved } from "./assemblyFlow";
import {
  billed,
  drill,
  heights,
  insert,
  openInSection,
  pickRim,
  plate,
  previewed,
  stackParts,
} from "./fastenerFlow";
import { expect, test } from "./fixtures";
import { installSceneProbe } from "./invariants";
import { SCREENSHOT_DIR, seedSession } from "./support";

/**
 * FASTENER-CSK-RIM, end to end: the outer rim of a countersink or counterbore
 * is picked, and the hole behind it says the size and the head.
 */

test.use({ deviceScaleFactor: process.env.UPDATE_SCREENSHOTS ? 2 : 1 });

const SHOTS = `${SCREENSHOT_DIR}/fastener-stacks`;
const HOLES = [
  [15, 20],
  [40, 20],
  [65, 20],
];

test("puts the head a countersink or a counterbore is made for", async ({
  page,
}) => {
  test.setTimeout(480_000);
  await installSceneProbe(page);
  const { token } = await seedSession(page);
  const size = { width: 80, height: 40 };
  const cover = await plate(page, token, "Cover", {
    ...size,
    holes: [],
    thickness: 12,
  });
  const csk = (width: number) => ({
    diameter: 6.6,
    mouth: width,
    params: {
      type: {
        kind: "countersink",
        csink_diameter_mm: width,
        csink_angle_deg: 90,
      },
    },
  });
  await drill(page, token, cover, { x: 40, y: 20, z: 12 }, 3200, [
    { at: [15, 20], ...csk(13.44) },
    {
      at: [40, 20],
      diameter: 6.6,
      mouth: 11,
      params: {
        type: {
          kind: "counterbore",
          cbore_diameter_mm: 11,
          cbore_depth_mm: 6.5,
        },
      },
    },
    { at: [65, 20], ...csk(11.44) },
  ]);
  const base = await plate(page, token, "Base", {
    ...size,
    holes: HOLES,
    thickness: 8,
    direction: "reverse",
  });
  const { assemblyId, ids } = await stackParts(page, token, "Recessed heads", [
    { ref: base, name: "Base <1>", z: 0 },
    { ref: cover, name: "Cover <1>", z: 0 },
  ]);
  const coverId = ids[1] as string;
  await page.goto(`/assemblies/${assemblyId}`);
  await waitForSolved(page);
  const designation = page.getByTestId("fastener-designation");
  const hole = page.getByTestId("fastener-hole");
  const misfit = page.getByTestId("fastener-misfit");

  // ——— A countersink: Ø6.6 behind a Ø13.44 rim, so an M6, flush ——————————
  await page.getByTestId("insert-fastener").click();
  await page.getByTestId("fastener-far-stack").selectOption("nut");
  await pickRim(page, coverId, 15, 12, 20, 6.8);
  await previewed(page, 2);
  await expect(hole).toContainText("6.6");
  // From the top of the head: 20 + 5.2 + one pitch = 26.2.
  await expect(designation).toHaveText("ISO 10642 M6 x 30");
  await expect(page.getByTestId("fastener-kind-note")).toBeVisible();
  await expect(misfit).toHaveCount(0);
  await expect(page.getByTestId("fastener-clash")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/countersunk-preview.png` });
  // A cap screw's head would drop into it.
  await page.getByTestId("fastener-kind-socket_head_cap_screw").click();
  await expect(misfit).toHaveAttribute("data-why", "falls_in");
  await page.getByTestId("fastener-kind-countersunk_screw").click();
  await previewed(page, 2);
  await insert(page, 4);

  // ——— A counterbore: a cap screw on its floor ——————————————————————————
  await page.getByTestId("insert-fastener").click();
  await pickRim(page, coverId, 40, 12, 20, 5.6);
  await previewed(page, 2);
  // 5.5 + 8 + 5.2 + 1 = 19.7.
  await expect(designation).toHaveText("ISO 4762 M6 x 20");
  await expect(misfit).toHaveCount(0);
  // The washer it would take is 12 wide, the counterbore 11.
  await page.getByTestId("fastener-head-washer").selectOption("washer");
  await expect(misfit).toHaveAttribute("data-why", "recess");
  await page.getByTestId("fastener-head-washer").selectOption("none");
  await previewed(page, 2);
  await insert(page, 6);

  // ——— A countersink 2 mm too narrow: 1 mm proud, and it says so ————————
  await page.getByTestId("insert-fastener").click();
  await pickRim(page, coverId, 65, 12, 20, 5.8);
  await previewed(page, 2);
  await expect(designation).toHaveText("ISO 10642 M6 x 30");
  await expect(misfit).toHaveAttribute("data-why", "proud");
  await expect(page.getByTestId("fastener-clash")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/countersunk-too-narrow.png` });
  await insert(page, 8);

  await page.getByTestId("check-interference").click();
  await expect(page.getByTestId("engagement-row")).toHaveCount(3, {
    timeout: 30_000,
  });
  await expect(page.getByTestId("clash-empty")).toBeVisible();
  await billed(page, {
    "ISO 10642 M6 x 30": 2,
    "ISO 4762 M6 x 20": 1,
    "ISO 4032 M6": 3,
  });
  expect(await heights(page, token, assemblyId)).toMatchObject({
    "ISO 10642 M6 x 30 <1>": [12],
    "ISO 4762 M6 x 20 <1>": [5.5],
    "ISO 10642 M6 x 30 <2>": [13],
  });
  await openInSection(
    page,
    token,
    assemblyId,
    -20,
    `${SHOTS}/recessed-heads-section.png`,
  );
});
