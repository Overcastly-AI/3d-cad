import { expect, test, type Page } from "./fixtures";
import { angleBetween, cameraPose, installSceneProbe } from "./invariants";
import { buildBracket, outlineSketch, PartWriter, rect } from "./materialParts";
import { openGroup, showFeature } from "./partBrowser";
import { createPartViaApi, SCREENSHOT_DIR, seedSession } from "./support";

/**
 * A face is selected by clicking it with no command open, as in Fusion and
 * Onshape (docs/design/workspace-redesign, slice 6), and a selected feature
 * lights the faces it made and no others.
 */
const SETTLE = { timeout: 60_000 };

const subject = (page: Page) => page.getByTestId("panel-subject");
const card = (page: Page, of: string) => page.getByTestId(`selected-${of}`);
const view = (page: Page) => page.getByTestId("viewport");
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `${SCREENSHOT_DIR}/select-face-${name}.png` });

interface Spot {
  x: number;
  y: number;
}

/** How far the view has turned since *from*, in degrees. */
const turned = async (
  page: Page,
  from: Awaited<ReturnType<typeof cameraPose>>,
) => angleBetween((await cameraPose(page)).direction, from.direction);

/** A plate with a wide hole through its middle: 6 flat faces and a wall. */
async function seedPlate(page: Page): Promise<string> {
  const { token } = await seedSession(page);
  const { id } = await createPartViaApi(page, token, "Plate");
  const part = new PartWriter(page, token, id);
  await part.extrude("Block", outlineSketch(rect(0, 0, 60, 60)), 20);
  await part.extrude("Bore", outlineSketch([], [{ x: 30, y: 30, r: 16 }]), 20, {
    operation: "cut",
  });
  await part.add("Next profile", {
    type: "sketch",
    version: 1,
    params: outlineSketch(rect(5, 5, 10, 10)),
  });
  // The same block again: it adds nothing, so it makes no face.
  await part.extrude("Filler", outlineSketch(rect(0, 0, 10, 60)), 20);
  return id;
}

async function openPart(page: Page, id: string): Promise<void> {
  await installSceneProbe(page);
  await page.goto(`/parts/${id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", SETTLE);
  await expect(page.getByTestId("body-inspector")).toBeVisible(SETTLE);
  await expect(view(page)).toHaveAttribute("data-total-faces", /[1-9]/, SETTLE);
}

/**
 * A point well inside each face in view, by the face's number: the viewport
 * says what the pointer is on, so nothing here guesses at the camera.
 */
async function facesInView(page: Page): Promise<Spot[]> {
  const box = (await view(page).boundingBox())!;
  const spots = new Map<string, Spot[]>();
  for (let dy = -168; dy <= 168; dy += 24) {
    for (let dx = -216; dx <= 216; dx += 24) {
      const at = {
        x: box.x + box.width / 2 + dx,
        y: box.y + box.height / 2 + dy,
      };
      await page.mouse.move(at.x, at.y);
      const face = await view(page).getAttribute("data-hovered-face");
      if (face !== null) spots.set(face, [...(spots.get(face) ?? []), at]);
    }
  }
  return [...spots.values()].map((all) => {
    const mid = {
      x: all.reduce((sum, at) => sum + at.x, 0) / all.length,
      y: all.reduce((sum, at) => sum + at.y, 0) / all.length,
    };
    const from = (at: Spot) => Math.hypot(at.x - mid.x, at.y - mid.y);
    return all.reduce((best, at) => (from(at) < from(best) ? at : best));
  });
}

/** The spots on the plate's top and on the hole's wall. */
async function topAndWall(page: Page) {
  let top: Spot | undefined;
  let wall: Spot | undefined;
  for (const at of await facesInView(page)) {
    await page.mouse.click(at.x, at.y);
    await expect(card(page, "face")).toBeVisible(SETTLE);
    const name = await subject(page).innerText();
    if (name === "Cylindrical face") wall = at;
    else if ((await card(page, "area").innerText()).includes("2,795.7"))
      top = at;
  }
  if (top === undefined || wall === undefined)
    throw new Error("the plate's top and its hole are not both in view");
  await page.keyboard.press("Escape");
  await expect(card(page, "face")).toHaveCount(0);
  return { top, wall };
}

/** A point of the 3D view with nothing under it and no strip over it. */
async function emptySpot(page: Page): Promise<Spot> {
  const box = (await view(page).boundingBox())!;
  return { x: box.x + box.width * 0.29, y: box.y + box.height * 0.8 };
}

test.describe("a face clicked with no command open", () => {
  test.use({ panelFolds: "closed", viewport: { width: 1440, height: 900 } });
  test.setTimeout(240_000);

  test("is selected, says what it is, and is let go", async ({ page }) => {
    await openPart(page, await seedPlate(page));
    const { top, wall } = await topAndWall(page);
    const maker = page.locator("[data-made-face]");

    await page.mouse.click(wall.x, wall.y);
    await expect(subject(page)).toHaveText("Cylindrical face");
    await expect(card(page, "size")).toContainText("Diameter");
    await expect(card(page, "size")).toContainText("32");
    await expect(card(page, "area")).toHaveCount(0);
    await expect(page.getByTestId("made-by")).toHaveText("Bore");
    await expect(maker).toContainText("Bore");
    await expect(view(page)).toHaveAttribute("data-selected-faces", "1");

    await page.mouse.click(top.x, top.y);
    await expect(subject(page)).toHaveText("Flat face");
    await expect(card(page, "area")).toContainText("2,795.7");
    await expect(page.getByTestId("made-by")).toHaveText("Block");
    await expect(maker).toContainText("Block");
    await expect(maker).toBeInViewport();

    // An orbit that starts on a face leaves the selection as it was.
    const from = await cameraPose(page);
    await page.mouse.move(wall.x, wall.y);
    await page.mouse.down();
    await page.mouse.move(wall.x + 60, wall.y + 10, { steps: 6 });
    await page.mouse.move(wall.x + 90, wall.y + 10, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => turned(page, from)).toBeGreaterThan(5);
    await expect(subject(page)).toHaveText("Flat face");
    await page.getByTestId("view-iso").click();
    await expect.poll(() => turned(page, from)).toBeLessThan(0.1);

    // One Escape, even with the pointer resting on another face.
    await page.mouse.move(wall.x, wall.y);
    await page.waitForTimeout(700);
    await page.keyboard.press("Escape");
    await expect(subject(page)).toHaveText("Plate");
    await expect(maker).toHaveCount(0);
    await expect(view(page)).toHaveAttribute("data-selected-faces", "0");

    // The right button asks about the face under it and changes nothing, and
    // the click that closes its menu does only that.
    await page.mouse.click(top.x, top.y);
    await expect(subject(page)).toHaveText("Flat face");
    const menu = page.getByTestId("viewport-context-menu");
    await page.mouse.click(wall.x, wall.y, { button: "right" });
    await expect(menu).toBeVisible();
    const empty = await emptySpot(page);
    await page.mouse.click(empty.x, empty.y);
    await expect(menu).toHaveCount(0);
    await expect(subject(page)).toHaveText("Flat face");
    // From the keyboard the menu is about the selected face.
    await page.keyboard.press("Shift+F10");
    await expect(menu).toBeVisible();
    await expect(menu).toContainText("New sketch here");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(subject(page)).toHaveText("Flat face");
    await page.mouse.click(empty.x, empty.y);
    await expect(subject(page)).toHaveText("Plate");

    // Picking in the browser takes over from the face, and the other way.
    await page.mouse.click(top.x, top.y);
    await expect(card(page, "face")).toBeVisible();
    await (await showFeature(page, 3)).click();
    await expect(card(page, "feature")).toBeVisible();
    await page.mouse.click(wall.x, wall.y);
    await expect(card(page, "face")).toBeVisible();
    await expect(page.getByTestId("feature-select-3")).toHaveAttribute(
      "aria-selected",
      "false",
    );
  });

  test("is what the next command starts from", async ({ page }) => {
    await openPart(page, await seedPlate(page));
    const { top, wall } = await topAndWall(page);
    const pick = async (at: Spot, name: string) => {
      await page.mouse.click(at.x, at.y);
      await expect(subject(page)).toHaveText(name);
    };

    await pick(top, "Flat face");
    await page.getByTestId("new-shell").click();
    await expect(page.getByTestId("shell-open-count")).toHaveText(
      "1 face open",
    );
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("shell-editor")).toHaveCount(0);

    // Fillet takes the edges around it: four sides and the rim, then the two
    // rims of the hole's wall.
    await pick(top, "Flat face");
    await page.getByTestId("new-fillet").click();
    await expect(page.getByTestId("selected-count")).toContainText("5");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("fillet-editor")).toHaveCount(0);
    await pick(wall, "Cylindrical face");
    await page.getByTestId("new-fillet").click();
    await expect(page.getByTestId("selected-count")).toContainText("2");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("fillet-editor")).toHaveCount(0);

    await pick(top, "Flat face");
    await page.getByTestId("new-extrude").click();
    await page.getByTestId("extrude-extent").selectOption("to_face");
    await expect(page.getByTestId("extrude-to-face-face")).toContainText("20");
    // While the command is open a click in the view is not a selection.
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("extrude-editor")).toHaveCount(0);

    // The sketch lies on it, and the next one asks for its plane again.
    await pick(top, "Flat face");
    await page.getByTestId("new-sketch").click();
    await expect(page.getByTestId("sketch-strip")).toBeVisible(SETTLE);
    await expect(page.getByTestId("sketch-step")).not.toHaveText(
      /plane/i,
      SETTLE,
    );
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("sketch-strip")).toHaveCount(0, SETTLE);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", SETTLE);
    await page.getByTestId("new-sketch").click();
    await expect(page.getByTestId("plane-XY")).toBeVisible();
  });

  test("opens a shell there, even before its details are here", async ({
    page,
  }) => {
    const { token } = await seedSession(page);
    const { id } = await createPartViaApi(page, token, "Box");
    const part = new PartWriter(page, token, id);
    await part.extrude("Block", outlineSketch(rect(0, 0, 60, 60)), 20);
    // Slow pick data, as on a big part.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/v1/**/overlay**", async (route) => {
      await held;
      await route.continue();
    });
    await openPart(page, id);
    const box = (await view(page).boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    // The face is lit at once; its card waits for the details.
    await expect(view(page)).toHaveAttribute("data-selected-faces", "1");
    await page.getByTestId("new-shell").click();
    const count = page.getByTestId("shell-open-count");
    await expect(count).toHaveText("Reading the face…");
    await expect(page.getByTestId("shell-submit")).toBeDisabled();
    release();
    await expect(count).toHaveText("1 face open", SETTLE);
    await page.getByTestId("shell-submit").click();
    await expect(page.getByTestId("shell-editor")).toHaveCount(0, SETTLE);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", SETTLE);
    // An open box has 11 faces; sealed it would have 12.
    await expect(view(page)).toHaveAttribute("data-total-faces", "11", SETTLE);
  });
});

test.describe("a face tapped with a finger", () => {
  test.use({
    panelFolds: "closed",
    hasTouch: true,
    viewport: { width: 1280, height: 800 },
  });
  test.setTimeout(240_000);

  test("is selected; a dragged finger turns the view", async ({ page }) => {
    await openPart(page, await seedPlate(page));
    const { top, wall } = await topAndWall(page);
    await page.touchscreen.tap(wall.x, wall.y);
    await expect(subject(page)).toHaveText("Cylindrical face");

    const from = await cameraPose(page);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, x?: number) =>
      cdp.send("Input.dispatchTouchEvent", {
        type: type as "touchStart",
        touchPoints: x === undefined ? [] : [{ x, y: top.y, id: 1 }],
      });
    await touch("touchStart", top.x);
    for (let step = 1; step <= 8; step += 1)
      await touch("touchMove", top.x + step * 12);
    await touch("touchEnd");
    await expect.poll(() => turned(page, from)).toBeGreaterThan(5);
    await expect(subject(page)).toHaveText("Cylindrical face");

    const empty = await emptySpot(page);
    await page.touchscreen.tap(empty.x, empty.y);
    await expect(subject(page)).toHaveText("Plate");
  });
});

test.describe("what a selection lights", () => {
  test.use({ panelFolds: "closed", viewport: { width: 1440, height: 900 } });
  test.setTimeout(240_000);

  test("a feature: only the faces it made, and it says when none is left", async ({
    page,
  }) => {
    await openPart(page, await seedPlate(page));
    await (await showFeature(page, 3)).click();
    await expect(view(page)).toHaveAttribute(
      "data-body-highlight",
      "feature",
      SETTLE,
    );
    await expect(view(page)).toHaveAttribute("data-selected-faces", "1");
    await expect(card(page, "no-faces")).toHaveCount(0);

    await (await showFeature(page, 6)).click();
    await expect(subject(page)).toHaveText("Filler");
    await expect(card(page, "no-faces")).toHaveText(
      "No face it made is left on the part.",
      SETTLE,
    );
    await expect(view(page)).toHaveAttribute("data-body-highlight", "none");
  });

  test("a body: all of it, whoever made each face", async ({ page }) => {
    const { token } = await seedSession(page);
    const { id } = await createPartViaApi(page, token, "Two blocks");
    const part = new PartWriter(page, token, id);
    await part.extrude("Left", outlineSketch(rect(0, 0, 20, 20)), 20);
    await part.extrude("Right", outlineSketch(rect(40, 0, 60, 20)), 20, {
      merge: false,
    });
    await part.extrude(
      "Right hole",
      outlineSketch([], [{ x: 50, y: 10, r: 4 }]),
      20,
      { operation: "cut" },
    );
    await openPart(page, id);
    await openGroup(page, "bodies");
    await page.getByTestId("body-select-1").click();
    await expect(card(page, "body")).toBeVisible();
    // Six sides and the hole's wall, of the thirteen faces of the part.
    await expect(view(page)).toHaveAttribute(
      "data-selected-faces",
      "7",
      SETTLE,
    );
    await expect(view(page)).toHaveAttribute("data-total-faces", "13");
  });

  test("on the bracket", async ({ page }) => {
    const { token } = await seedSession(page);
    const { id } = await createPartViaApi(page, token, "Shelf bracket");
    await buildBracket(new PartWriter(page, token, id));
    await openPart(page, id);
    await (await showFeature(page, 3)).click();
    await expect(subject(page)).toHaveText("Foot holes");
    await expect(view(page)).toHaveAttribute(
      "data-selected-faces",
      "2",
      SETTLE,
    );
    await shot(page, "feature-1440");
    for (const at of await facesInView(page)) {
      await page.mouse.click(at.x, at.y);
      await expect(card(page, "face")).toBeVisible(SETTLE);
      if ((await page.getByTestId("made-by").innerText()) === "Bore") break;
    }
    await expect(card(page, "size")).toContainText("22");
    await expect(page.locator("[data-made-face]")).toContainText("Bore");
    const empty = await emptySpot(page);
    await page.mouse.move(empty.x, empty.y);
    await shot(page, "hole-1440");
  });
});
