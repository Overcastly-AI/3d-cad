import { expect, test, type Page } from "./fixtures";
import { outlineSketch, PartWriter, rect } from "./materialParts";
import { api } from "./otherWindow";
import { quiet } from "./quiet";
import {
  card,
  facesInView,
  openPart,
  SETTLE,
  type Spot,
  subject,
  view,
} from "./selectFace";
import { createPartViaApi, seedSession } from "./support";

/**
 * WHAT IS LIT IS WHAT A TOOL GETS. A face clicked before the part changed, here
 * by an undo or by another window, was still handed to the next command after
 * the body it was on had gone, with nothing lit to say so.
 */
test.use({ panelFolds: "closed", viewport: { width: 1440, height: 900 } });
test.setTimeout(240_000);

/** A 60 x 60 block, and what sets its height as another window would. */
async function seedBlock(page: Page) {
  const { token } = await seedSession(page);
  const { id } = await createPartViaApi(page, token, "Box");
  const part = new PartWriter(page, token, id);
  const block = await part.extrude(
    "Block",
    outlineSketch(rect(0, 0, 60, 60)),
    20,
  );
  const { get, send } = api(page, token, `/parts/${id}`);
  const features = async () => (await get("/features")).features;
  const setHeight = async (distance_mm: number) => {
    const tree = await get("/features");
    const { feature } = tree.features.find(
      (one: { id: string }) => one.id === block,
    );
    await send("PATCH", `/features/${block}`, {
      expected_tree_version: tree.tree_version,
      feature: { ...feature, params: { ...feature.params, distance_mm } },
    });
  };
  return { id, setHeight, features };
}

/** A spot on a face of this area. */
async function faceOf(page: Page, area: string): Promise<Spot> {
  for (const at of await facesInView(page)) {
    await page.mouse.click(at.x, at.y);
    await expect(card(page, "face")).toBeVisible(SETTLE);
    if ((await card(page, "area").innerText()).includes(area)) return at;
  }
  throw new Error(`no face of ${area} in view`);
}

const lookAgain = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));

for (const by of ["an undo", "another window"] as const) {
  test(`${by} takes the clicked face away, and no tool gets it`, async ({
    page,
  }) => {
    const { id, setHeight, features } = await seedBlock(page);
    await setHeight(30);
    await openPart(page, id);
    await faceOf(page, "1,800");
    await expect(view(page)).toHaveAttribute("data-selected-faces", "1");

    if (by === "an undo") await page.keyboard.press("Control+z");
    else {
      await setHeight(20);
      await lookAgain(page);
    }
    await expect(subject(page)).toHaveText("Box", SETTLE);
    await expect(view(page)).toHaveAttribute("data-selected-faces", "0");
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", SETTLE);
    await quiet(page);

    await page.getByTestId("new-shell").click();
    await expect(page.getByTestId("shell-open-count")).toHaveText(
      "No faces open — a sealed hollow",
    );
    await page.getByTestId("shell-cancel").click();
    await expect(page.getByTestId("shell-editor")).toHaveCount(0);
    await page.getByTestId("new-hole").click();
    await expect(page.getByTestId("hole-face-empty")).toBeVisible();
    await page.getByTestId("hole-cancel").click();
    await expect(page.getByTestId("hole-editor")).toHaveCount(0);
    await page.getByTestId("new-fillet").click();
    await expect(page.getByTestId("fillet-editor")).toBeVisible();
    await expect(page.getByTestId("selected-count")).not.toContainText(/[1-9]/);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("fillet-editor")).toHaveCount(0);
    await page.getByTestId("new-sketch").click();
    await expect(page.getByTestId("plane-XY")).toBeVisible();
    // The commands above opened and closed since: nothing to explain here.
    await expect(page.getByTestId("plane-note")).toHaveCount(0);
    await quiet(page);
    expect(await features()).toHaveLength(2);
  });
}

test("New sketch says why it asks for a plane when the face is gone", async ({
  page,
}) => {
  const { id, setHeight } = await seedBlock(page);
  await setHeight(30);
  await openPart(page, id);
  await faceOf(page, "1,800");
  await page.keyboard.press("Control+z");
  await expect(subject(page)).toHaveText("Box", SETTLE);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", SETTLE);
  await quiet(page);
  await page.getByTestId("new-sketch").click();
  await expect(page.getByTestId("plane-note")).toHaveText(
    "That face is gone. Pick a plane or a face.",
  );
  // Once said, it is not said again.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("plane-XY")).toHaveCount(0);
  await page.getByTestId("new-sketch").click();
  await expect(page.getByTestId("plane-XY")).toBeVisible();
  await expect(page.getByTestId("plane-note")).toHaveCount(0);
});

test("Shell asks for the face again when another window changed the part", async ({
  page,
}) => {
  const { id, setHeight } = await seedBlock(page);
  // Slow pick data, as on a big part.
  await page.route("**/api/v1/**/overlay**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await openPart(page, id);
  await setHeight(30);
  const box = (await view(page).boundingBox())!;
  const top = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.click(top.x, top.y);
  await expect(view(page)).toHaveAttribute("data-selected-faces", "1");
  await page.getByTestId("new-shell").click();
  const count = page.getByTestId("shell-open-count");
  await expect(count).toHaveText(
    "The part changed. Click the face again.",
    SETTLE,
  );
  await expect(page.getByTestId("shell-submit")).toBeDisabled();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("shell-editor")).toBeVisible();

  await page.mouse.click(top.x, top.y);
  await expect(count).toHaveText("1 face open");
  await page.getByTestId("shell-submit").click();
  await expect(page.getByTestId("shell-editor")).toHaveCount(0, SETTLE);
  // An open box has 11 faces; sealed it would have 12.
  await expect(view(page)).toHaveAttribute("data-total-faces", "11", SETTLE);
});
