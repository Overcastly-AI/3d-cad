/**
 * DATUM-PLANE-VISIBLE — an authored datum plane is drawn where it is, as a
 * sized translucent sheet with its name, the way Fusion 360 draws a
 * construction plane; before, it was a tree row and a plane-picker chip only
 * (`duct-datum-not-drawn.png`). In the sketch plane-pick step the sheet is a
 * target: a click on it starts the sketch on that datum.
 *
 * Fixture: a 20 mm cube, an offset datum 30 mm above XY, and a datum through
 * the X axis at 45 degrees to XY.
 */
import { expect, test } from "./fixtures";

import {
  installSceneProbe,
  namedWorldBox,
  waitForCameraStill,
} from "./invariants";
import { createFeature, seedCube } from "./partSeed";
import {
  createPartViaApi,
  SCREENSHOT_DIR,
  seedSession,
  waitForFrames,
} from "./support";
import { screenOfOcct } from "./worldScreen";

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

test("offset and angled datums are drawn, and a click picks one as the sketch plane", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await installSceneProbe(page);
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, "Datum sheets");
  const version = await seedCube(page, account.token, part.id);
  const offset = await createFeature(page, account.token, part.id, {
    name: "Lid plane",
    feature: {
      type: "datum",
      version: 1,
      params: { kind: "offset", base: "XY", offset_mm: 30, flip: false },
    },
    expected_tree_version: version,
  });
  const angled = await createFeature(page, account.token, part.id, {
    name: "Ramp plane",
    feature: {
      type: "datum",
      version: 1,
      params: {
        kind: "angle",
        line: { kind: "origin_axis", axis: "X" },
        reference: { kind: "datum_plane", plane: "XY" },
        angle_deg: 45,
        flip: false,
      },
    },
    expected_tree_version: offset.tree_version,
  });
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 90_000,
  });
  await waitForCameraStill(page);
  await waitForFrames(page, 4);

  // DRAWN where they are. Scene y is OCCT z: the offset sheet lies flat at 30.
  const lid = await namedWorldBox(
    page,
    `datum-feature-sheet-${offset.feature.id}`,
  );
  expect(lid, "the offset datum is drawn").not.toBeNull();
  expect(lid?.min[1]).toBeCloseTo(30, 3);
  expect(lid?.max[1]).toBeCloseTo(30, 3);
  const size = (lid?.max[0] ?? 0) - (lid?.min[0] ?? 0);
  expect(size, "sized like the origin sheets").toBeGreaterThan(20);
  // The 45 degree plane rises as far as it runs back.
  const ramp = await namedWorldBox(
    page,
    `datum-feature-sheet-${angled.feature.id}`,
  );
  expect(ramp, "the angled datum is drawn").not.toBeNull();
  const rise = (ramp?.max[1] ?? 0) - (ramp?.min[1] ?? 0);
  const run = (ramp?.max[2] ?? 0) - (ramp?.min[2] ?? 0);
  expect(rise).toBeGreaterThan(10);
  expect(rise).toBeCloseTo(run, 1);
  await expect(
    page.getByTestId(`datum-feature-label-${offset.feature.id}`),
  ).toHaveText("Lid plane");
  await expect(
    page.getByTestId(`datum-feature-label-${angled.feature.id}`),
  ).toHaveText("Ramp plane");
  // Stand back: the fit frames the body, and the lid is 10 mm above it.
  await page.mouse.move(900, 450);
  for (let i = 0; i < 8; i += 1) {
    await page.mouse.wheel(0, 400);
    await waitForFrames(page, 2);
  }
  await waitForCameraStill(page);
  await page.mouse.move(5, 300);
  await waitForFrames(page, 4);
  await page.screenshot({
    path: `${SCREENSHOT_DIR}/selection-datum-drawn.png`,
  });

  // PICKED in the plane step: hover lights it, a click sketches on it.
  await page.getByTestId("new-sketch").click();
  await expect(page.getByTestId("sketch-step")).toHaveText("Pick a plane");
  await waitForCameraStill(page);
  await waitForFrames(page, 4);
  // A point where the lid is the NEAREST thing under the pointer. Sheets
  // cross here (the origin sheets, the ramp) and the nearest one rightly
  // claims the pointer, as does the cube; so walk points of the lid and take
  // the first the lid answers for. Each probe starts parked off the body.
  const lidLabel = page.getByTestId(`datum-feature-label-${offset.feature.id}`);
  let onLid: { x: number; y: number } | null = null;
  for (const f of [0.4, 0.3, 0.2]) {
    for (const [x, y] of [
      [f, -f],
      [f, f],
      [-f, -f],
      [-f, f],
    ] as const) {
      if (onLid !== null) break;
      const at = await screenOfOcct(page, [x * size, y * size, 30]);
      await page.mouse.move(5, 300);
      await page.mouse.move(at.x, at.y);
      await waitForFrames(page, 2);
      if ((await lidLabel.getAttribute("data-hovered")) === "true") onLid = at;
    }
  }
  expect(onLid, "some point of the lid takes the pointer").not.toBeNull();
  if (onLid === null) return;
  await expect(lidLabel).toHaveAttribute("data-hovered", "true");
  await page.screenshot({ path: `${SCREENSHOT_DIR}/selection-datum-pick.png` });
  await page.mouse.click(onLid.x, onLid.y);
  await expect(page.getByTestId("dro-plane")).toHaveText("XY +30", {
    timeout: 15_000,
  });
});
