import { expect, test, type Page } from "./fixtures";
import { outlineSketch, PartWriter, rect } from "./materialParts";
import { api } from "./otherWindow";
import { showFeature } from "./partBrowser";
import { calibratePlane } from "./planeMap";
import { quiet } from "./quiet";
import { openPart, SETTLE, view } from "./selectFace";
import { createPartViaApi, seedSession } from "./support";

/**
 * THE FACE'S CENTER IS WHERE THE FACE IS NOW. A sketch on a face keeps its zero
 * at the point that was picked (the kernel's rule, so what is drawn does not
 * slide), and that point was offered as "Face center" for good: on a 100 mm
 * block cut down to 60, a hole snapped to it was 20 mm off.
 */
test.use({ panelFolds: "closed", viewport: { width: 1440, height: 900 } });
test.setTimeout(240_000);

const WIDE = outlineSketch(rect(0, 0, 100, 60));
const NARROW = outlineSketch(rect(0, 0, 60, 60));

/** A 100 x 60 x 20 block, and what makes it 60 wide as another window would. */
async function seedBlock(page: Page) {
  const { token } = await seedSession(page);
  const { id } = await createPartViaApi(page, token, "Block");
  const part = new PartWriter(page, token, id);
  const block = await part.extrude("Block", WIDE, 20);
  const { get, send } = api(page, token, `/parts/${id}`);
  const narrow = async () => {
    const tree = await get("/features");
    await send("PATCH", `/features/${tree.features[0].id}`, {
      expected_tree_version: tree.tree_version,
      feature: { type: "sketch", version: 1, params: NARROW },
    });
  };
  /** The centers of the circles on the face, in the sketch's own mm. */
  const circles = async () =>
    (await get("/features")).features
      .at(-1)
      .feature.params.entities.filter(
        (one: { kind: string }) => one.kind === "circle",
      )
      .map((one: { center: unknown }) => one.center);
  return { id, part, block, narrow, circles };
}

/** The zero is at x 50 of the part, and the face's center at x 30. */
async function drawAtTheCenter(page: Page) {
  const origin = page.getByTestId("sketch-origin");
  await expect(origin).toHaveAttribute("data-origin-label", "Origin", SETTLE);
  await quiet(page);
  const at = await calibratePlane(page, { x: 640, y: 560 }, { x: 800, y: 400 });
  await page.keyboard.press("c");
  const marker = page.getByTestId("snap-marker");
  const zero = at({ x: 0, y: 0 });
  await page.mouse.move(zero.x + 3, zero.y + 2);
  await expect(marker).toHaveText("Origin");
  const center = at({ x: -20, y: 0 });
  await page.mouse.move(center.x + 3, center.y + 2);
  await expect(marker).toHaveText("Face center");
  await page.mouse.click(center.x + 3, center.y + 2);
  const rim = at({ x: -12, y: 0 });
  await page.mouse.move(rim.x, rim.y);
  await page.mouse.click(rim.x, rim.y);
}

const expectCentered = (circles: () => Promise<{ x: number; y: number }[]>) =>
  expect
    .poll(async () => {
      const [center, ...more] = await circles();
      return (
        center !== undefined &&
        more.length === 0 &&
        Math.hypot(center.x + 20, center.y) < 1e-6
      );
    }, SETTLE)
    .toBe(true);

test("a face sketch reopened after a resize", async ({ page }) => {
  const { id, part, block, narrow, circles } = await seedBlock(page);
  const plane = await part.add("Plane1", {
    type: "datum",
    version: 1,
    params: {
      kind: "on_face",
      offset_mm: 0,
      face: {
        kind: "subshape",
        feature_id: block,
        subshape_type: "face",
        selector: {
          selector_version: 1,
          signature: {
            normal: { x: 0, y: 0, z: 1 },
            centroid: { x: 50, y: 30, z: 20 },
            area_mm2: 6000,
          },
        },
      },
    },
  });
  await part.add("On the face", {
    type: "sketch",
    version: 1,
    params: {
      ...outlineSketch(rect(-10, -25, 0, -20)),
      plane: { kind: "feature", feature_id: plane },
    },
  });
  await narrow();
  await openPart(page, id);
  await (await showFeature(page, 3)).dblclick();
  await expect(page.getByTestId("sketch-strip")).toBeVisible(SETTLE);
  await drawAtTheCenter(page);
  await expectCentered(circles);
});

test("a sketch on a face that another window has just resized", async ({
  page,
}) => {
  const { id, narrow, circles } = await seedBlock(page);
  await openPart(page, id);
  const box = (await view(page).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByTestId("selected-area")).toContainText(
    "6,000",
    SETTLE,
  );
  await narrow();
  await page.getByTestId("new-sketch").click();
  await expect(page.getByTestId("sketch-step")).toHaveText("On Face", SETTLE);
  await drawAtTheCenter(page);
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0, SETTLE);
  await expectCentered(circles);
});
