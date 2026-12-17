import { expect, test, type Page } from "./fixtures";

import { SCREENSHOT_DIR, seedSession } from "./support";

/**
 * MULTI-PROFILE-EXTRUDE and EXTRUDE-EXTENTS, end to end on the real stack.
 *
 * Each part is one of the kernel goldens, seeded through the gateway up to the
 * profile; the extrude is authored in the editor, and the body's volume is the
 * golden's hand-derived number:
 *
 * - several regions: the plate and the 4 bosses + 4 ribs sketch of
 *   `extrude-multi-region-4-bosses-4-ribs-plate-100x80x8`, 68800 + 1500 pi;
 * - Through All - Both: the cross hole of
 *   `extrude-cut-through-all-both-cross-hole-r3-40x25x10`, 10000 - 225 pi;
 * - To Next: the near wall of the square tube of
 *   `extrude-cut-to-next-near-wall-square-tube-20x20-t4-l60`, 15360 - 36 pi;
 * - To Face on a PICKED face: a post r4 from z = 30 down to a 40 x 25 x 10
 *   block's top, 10000 + 16 pi * 20 (the face pick the datum editor uses).
 */

test.use({ deviceScaleFactor: 2 });

type Point = readonly [number, number];

function line(id: string, a: Point, b: Point) {
  return {
    id,
    kind: "line",
    start: { x: a[0], y: a[1] },
    end: { x: b[0], y: b[1] },
  };
}

function rect(prefix: string, x0: number, y0: number, x1: number, y1: number) {
  const c: Point[] = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  return c.map((p, i) => line(`${prefix}${i + 1}`, p, c[(i + 1) % 4] as Point));
}

function circle(id: string, x: number, y: number, radius: number) {
  return { id, kind: "circle", center: { x, y }, radius };
}

function sketch(plane: unknown, entities: unknown[]) {
  return {
    type: "sketch",
    version: 1,
    params: { plane, entities, constraints: [] },
  };
}

const XY = { kind: "datum_plane", plane: "XY" };

function onDatum(featureId: string) {
  return { kind: "feature", feature_id: featureId };
}

function extrude(profile: string, distance: number) {
  return {
    type: "extrude",
    version: 1,
    params: {
      profile: { kind: "feature", feature_id: profile },
      distance_mm: distance,
      operation: "add",
      direction: "normal",
      merge: true,
    },
  };
}

function datum(base: string, offset: number) {
  return {
    type: "datum",
    version: 1,
    params: { base, offset_mm: offset, flip: false },
  };
}

type Post = (name: string, feature: unknown) => Promise<string>;

/** A part seeded through the real gateway, then opened in the app. */
async function openSeeded(
  page: Page,
  name: string,
  build: (post: Post) => Promise<void>,
): Promise<{ partId: string; token: string }> {
  const account = await seedSession(page);
  const headers = { Authorization: `Bearer ${account.token}` };
  const partResponse = await page.request.post("/api/v1/parts", {
    data: { name },
    headers,
  });
  if (!partResponse.ok()) {
    throw new Error(`e2e create part failed: ${partResponse.status()}`);
  }
  const partId = ((await partResponse.json()) as { id: string }).id;
  let version = 0;
  await build(async (featureName, feature) => {
    const response = await page.request.post(
      `/api/v1/parts/${partId}/features`,
      {
        data: { name: featureName, feature, expected_tree_version: version },
        headers,
      },
    );
    if (!response.ok()) {
      throw new Error(
        `e2e feature failed: ${response.status()} ${await response.text()}`,
      );
    }
    const json = (await response.json()) as {
      feature: { id: string };
      tree_version: number;
    };
    version = json.tree_version;
    return json.feature.id;
  });
  await page.goto(`/parts/${partId}`);
  await expect(page.getByTestId("body-inspector")).toBeVisible({
    timeout: 30_000,
  });
  return { partId, token: account.token };
}

async function bodyVolume(page: Page): Promise<number> {
  const text = await page.getByTestId("prop-volume").innerText();
  const match = text.match(/[\d,]+(?:\.\d+)?/);
  return match ? Number.parseFloat(match[0].replace(/,/g, "")) : Number.NaN;
}

async function expectVolume(page: Page, mm3: number): Promise<void> {
  await expect
    .poll(async () => Math.abs((await bodyVolume(page)) - mm3), {
      timeout: 30_000,
    })
    .toBeLessThan(0.01);
}

async function openExtrude(page: Page, profile: string): Promise<void> {
  await expect(page.getByTestId("new-extrude")).toBeEnabled({
    timeout: 30_000,
  });
  await page.getByTestId("new-extrude").click();
  await expect(page.getByTestId("extrude-editor")).toBeVisible();
  await page.getByTestId("extrude-profile").selectOption({ label: profile });
}

/** The pick node with the greatest z in its accessible name (a top face). */
async function clickTopFace(page: Page): Promise<void> {
  const nodes = page.locator('[data-testid^="plane-pick-face-"]');
  await expect(nodes.first()).toBeVisible({ timeout: 20_000 });
  const count = await nodes.count();
  let bestZ = -Infinity;
  let bestIndex = 0;
  for (let i = 0; i < count; i += 1) {
    const label = (await nodes.nth(i).getAttribute("aria-label")) ?? "";
    const nums = label.match(/-?\d+(?:\.\d+)?/g) ?? [];
    const z = Number.parseFloat(nums[nums.length - 1] as string);
    if (Number.isFinite(z) && z > bestZ) {
      bestZ = z;
      bestIndex = i;
    }
  }
  await nodes.nth(bestIndex).click();
}

test.describe("Extrude: several regions and end conditions", () => {
  test("4 bosses and 4 ribs extrude in one feature and join the plate", async ({
    page,
  }) => {
    await openSeeded(page, "Bosses and ribs", async (post) => {
      const plate = await post(
        "Plate profile",
        sketch(XY, rect("p", -50, -40, 50, 40)),
      );
      await post("Plate", extrude(plate, 8));
      const top = await post("Top", datum("XY", 8));
      await post(
        "Bosses and ribs",
        sketch(onDatum(top), [
          circle("boss1", -35, -25, 5),
          circle("boss2", 35, -25, 5),
          circle("boss3", 35, 25, 5),
          circle("boss4", -35, 25, 5),
          ...rect("ribs", -20, -21, 20, -19),
          ...rect("ribn", -20, 19, 20, 21),
          ...rect("ribe", 29, -20, 31, 20),
          ...rect("ribw", -31, -20, -29, 20),
        ]),
      );
    });
    await expectVolume(page, 64000);
    await openExtrude(page, "Bosses and ribs");
    await page.getByTestId("extrude-distance").fill("15");
    await page.waitForTimeout(400); // let the throttled ghost settle
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/extrude-multi-region.png`,
    });
    await page.getByTestId("extrude-distance").press("Enter");
    await expectVolume(page, 68800 + 1500 * Math.PI);
    await expect(page.getByTestId("extrude-error")).toHaveCount(0);
  });

  test("Through All - Both cuts a cross hole from a mid-plane", async ({
    page,
  }) => {
    const seeded = await openSeeded(page, "Cross hole", async (post) => {
      const block = await post(
        "Block profile",
        sketch(XY, rect("b", 0, 0, 40, 25)),
      );
      await post("Block", extrude(block, 10));
      const mid = await post("Mid plane", datum("XZ", -12.5));
      await post("Bore", sketch(onDatum(mid), [circle("bore", 20, 5, 3)]));
    });
    await expectVolume(page, 10000);
    await openExtrude(page, "Bore");

    // Through All is a cut's: not offered on an add.
    const options = page.getByTestId("extrude-extent").locator("option");
    await expect(options).toHaveCount(4);
    await page.getByTestId("extrude-op-cut").click();
    await expect(options).toHaveCount(6);
    await page.getByTestId("extrude-extent").selectOption("through_all_both");
    // No distance to type, and no side to flip.
    await expect(page.getByTestId("extrude-distance")).toHaveCount(0);
    await expect(page.getByTestId("extrude-dir-normal")).toHaveCount(0);
    await expect(page.getByTestId("extrude-direction-hint")).toContainText(
      "both sides",
    );
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/extrude-through-all-both.png`,
    });

    // Switching back to Add clears the cut-only extent.
    await page.getByTestId("extrude-op-add").click();
    await expect(page.getByTestId("extrude-extent")).toHaveValue("one_side");
    await page.getByTestId("extrude-op-cut").click();
    await page.getByTestId("extrude-extent").selectOption("through_all_both");

    await page.getByTestId("extrude-submit").click();
    await expectVolume(page, 10000 - 225 * Math.PI);
    const tree = await page.request.get(
      `/api/v1/parts/${seeded.partId}/features`,
      { headers: { Authorization: `Bearer ${seeded.token}` } },
    );
    const extrudes = (
      (await tree.json()) as {
        features: {
          feature: { type: string; params: Record<string, unknown> };
        }[];
      }
    ).features.filter((f) => f.feature.type === "extrude");
    expect(extrudes.map((f) => f.feature.params.extent)).toEqual([
      undefined,
      "through_all_both",
    ]);
  });

  test("To Next cuts the near wall of a tube only", async ({ page }) => {
    await openSeeded(page, "Tube", async (post) => {
      const section = await post(
        "Tube section",
        sketch(XY, [
          ...rect("o", -10, -10, 10, 10),
          ...rect("i", -6, -6, 6, 6),
        ]),
      );
      await post("Tube", extrude(section, 60));
      const side = await post("Side plane", datum("YZ", 20));
      await post("Port", sketch(onDatum(side), [circle("bore", 0, 30, 3)]));
    });
    await expectVolume(page, 15360);
    await openExtrude(page, "Port");
    await page.getByTestId("extrude-op-cut").click();
    await page.getByTestId("extrude-extent").selectOption("to_next");
    await page.getByTestId("extrude-dir-reverse").click();
    await page.getByTestId("extrude-submit").click();
    await expectVolume(page, 15360 - 36 * Math.PI);
  });

  test("To Face runs a post down to a picked face", async ({ page }) => {
    await openSeeded(page, "Post to face", async (post) => {
      const block = await post(
        "Block profile",
        sketch(XY, rect("b", 0, 0, 40, 25)),
      );
      await post("Block", extrude(block, 10));
      const high = await post("High plane", datum("XY", 30));
      await post("Post", sketch(onDatum(high), [circle("post", 20, 12.5, 4)]));
    });
    await expectVolume(page, 10000);
    await openExtrude(page, "Post");
    await page.getByTestId("extrude-extent").selectOption("to_face");
    await expect(page.getByTestId("extrude-distance")).toHaveCount(0);
    // Nothing chosen yet: Create says why.
    await expect(page.getByTestId("extrude-submit")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await page.getByTestId("extrude-to-face-pick").click();
    await clickTopFace(page);
    await expect(page.getByTestId("extrude-to-face-face")).toContainText("10");
    await page.screenshot({ path: `${SCREENSHOT_DIR}/extrude-to-face.png` });
    await page.getByTestId("extrude-submit").click();
    await expectVolume(page, 10000 + 16 * Math.PI * 20);
    await expect(page.getByTestId("extrude-error")).toHaveCount(0);
  });
});
