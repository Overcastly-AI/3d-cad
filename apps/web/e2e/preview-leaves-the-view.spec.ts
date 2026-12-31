import { expect, type Page, test } from "./fixtures";
import { createFeature, SQUARE_20 } from "./partSeed";
import { createPartViaApi, seedSession } from "./support";

/** Brass pixels in the middle of the view: a preview and its arrow. */
async function brass(page: Page): Promise<number> {
  const png = await page.screenshot({
    clip: { x: 400, y: 200, width: 700, height: 550 },
  });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("no 2d context");
    context.drawImage(image, 0, 0);
    const { data: px } = context.getImageData(0, 0, image.width, image.height);
    let count = 0;
    for (let i = 0; i < px.length; i += 4)
      if ((px[i] ?? 0) - (px[i + 2] ?? 0) > 60) count += 1;
    return count;
  }, png.toString("base64"));
}

test("a cancelled command's preview leaves the view by itself", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  const { id } = await createPartViaApi(page, token, "Cancelled extrude");
  await createFeature(page, token, id, {
    name: "Sketch1",
    feature: { type: "sketch", version: 1, params: SQUARE_20 },
    expected_tree_version: 0,
  });
  await page.goto(`/parts/${id}`);
  await page.getByTestId("new-extrude").click();
  await expect
    .poll(() => brass(page), { timeout: 30_000 })
    .toBeGreaterThan(500);
  // The pointer stays where it is: a move over the view would draw a frame.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("extrude-editor")).toHaveCount(0);
  await expect.poll(() => brass(page), { timeout: 15_000 }).toBeLessThan(20);
});
