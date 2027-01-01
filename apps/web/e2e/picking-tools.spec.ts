/**
 * PICKING IN A BUSY MODEL (benchmark 2026-12, top-15 items 1 and 15), each
 * tool driven with the real pointer on the benchmark enclosure's rib floor:
 *
 *  - a busy pick shows its marks only near the cursor;
 *  - the selection filter bar and its X / E keys;
 *  - Select Other on Alt-click lists what is under the cursor, front to back,
 *    and a row pre-highlights and takes its edge;
 *  - no re-frame after the first pick of a zoomed-in view, and no orbit
 *    inertia after a drag;
 *  - window and crossing box select, in the part and in the sketch.
 */
import { expect, test, type Page } from "./fixtures";

import {
  cameraPose,
  installSceneProbe,
  waitForCameraStill,
} from "./invariants";
import { BOX, LIP, ribRootEdges, seedRibEnclosure } from "./ribEnclosure";
import {
  createPartViaApi,
  SCREENSHOT_DIR,
  seedSession,
  waitForFrames,
} from "./support";
import { screenOfOcct } from "./worldScreen";

test.use({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });

const SHOTS = `${SCREENSHOT_DIR}/picking-2026-12`;

async function armRibFillet(page: Page): Promise<void> {
  await installSceneProbe(page);
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, "Rib enclosure");
  await seedRibEnclosure(page, account.token, part.id);
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 120_000,
  });
  await waitForCameraStill(page, { timeoutMs: 90_000 });
  await page.getByTestId("new-fillet").click();
  await page.getByTestId("fillet-radius").fill("0.5");
  const pickMode = page.getByTestId("fillet-mode-pick");
  if ((await pickMode.getAttribute("aria-pressed")) !== "true")
    await pickMode.click();
  await expect(
    page.locator('[data-testid^="edge-pick-"]').first(),
  ).toBeAttached({ timeout: 60_000 });
  await waitForCameraStill(page, { timeoutMs: 90_000 });
  await waitForFrames(page, 4);
}

/** Overlay index of the offered edge centred at `centre`. */
async function edgeAt(
  page: Page,
  centre: { x: number; y: number; z: number },
): Promise<number> {
  const labels = await page
    .locator('[data-testid^="edge-pick-"]')
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("aria-label")));
  for (const label of labels) {
    const m =
      /^Edge (\d+), .*centered at (-?[\d.]+), (-?[\d.]+), (-?[\d.]+) millimeters/.exec(
        label ?? "",
      );
    if (
      m !== null &&
      Math.abs(Number(m[2]) - centre.x) < 0.11 &&
      Math.abs(Number(m[3]) - centre.y) < 0.11 &&
      Math.abs(Number(m[4]) - centre.z) < 0.11
    )
      return Number(m[1]) - 1;
  }
  throw new Error(`no edge centred at ${JSON.stringify(centre)}`);
}

const pickedCount = async (page: Page) =>
  page.locator('[data-testid^="edge-pick-"][aria-pressed="true"]').count();

/** The viewport's box. */
async function emptyCorner(page: Page) {
  const box = await page.getByTestId("viewport").boundingBox();
  if (box === null) throw new Error("no viewport");
  return box;
}

/** The part's screen bounds, from its eight projected corners. */
async function partBounds(page: Page) {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const x of [0, BOX.w])
    for (const y of [0, BOX.d])
      for (const z of [0, BOX.h + LIP]) {
        const p = await screenOfOcct(page, [x, y, z]);
        xs.push(p.x);
        ys.push(p.y);
      }
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

test("marks near the cursor, filters, and Select Other", async ({ page }) => {
  test.setTimeout(300_000);
  await armRibFillet(page);

  // MARKS: the enclosure offers far more than the busy threshold, and with
  // the pointer parked off the model none of them is drawn.
  const viewport = page.getByTestId("viewport");
  const box = await emptyCorner(page);
  await page.mouse.move(box.x + 560, box.y + 40);
  await waitForFrames(page, 2);
  const slots = page.locator("[data-pick-slot]");
  const total = await slots.count();
  expect(total).toBeGreaterThan(24);
  const far = await page
    .locator('[data-pick-slot][data-pick-far="true"]')
    .count();
  expect(far).toBe(total);
  // Near a rib root, the marks around the cursor come up, and only those.
  const root = ribRootEdges()[2];
  if (root === undefined) throw new Error("fixture");
  const near = await screenOfOcct(page, [root.x, 20, root.z]);
  await page.mouse.move(near.x, near.y);
  await waitForFrames(page, 2);
  const shown =
    total -
    (await page.locator('[data-pick-slot][data-pick-far="true"]').count());
  expect(shown).toBeGreaterThan(0);
  expect(shown).toBeLessThan(total / 2);
  await page.screenshot({ path: `${SHOTS}/after-marks-near-cursor.png` });

  // FILTERS: the fillet scopes faces and edges; E takes edges out of play.
  const bar = page.getByTestId("selection-filter");
  await expect(bar).toBeVisible();
  await expect(page.getByTestId("selection-filter-edges")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("selection-filter-vertices")).toHaveCount(0);
  // The keys belong to the viewport, not to a focused field: as after a
  // viewport pick, focus is off the radius field.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press("e");
  await expect(page.getByTestId("selection-filter-edges")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.locator('[data-testid^="edge-pick-"]')).toHaveCount(0);
  await page.mouse.move(near.x + 1, near.y);
  await expect(viewport).not.toHaveAttribute("data-edge-pick-hover", /.*/);
  await page.keyboard.press("e");
  await expect(
    page.locator('[data-testid^="edge-pick-"]').first(),
  ).toBeAttached();

  // SELECT OTHER: Alt-click at a rib root lists it with what is around it,
  // nearest first; hovering its row pre-highlights it; clicking takes it.
  const target = await edgeAt(page, root);
  await page.keyboard.down("Alt");
  await page.mouse.click(near.x, near.y);
  await page.keyboard.up("Alt");
  const list = page.getByTestId("select-other");
  await expect(list).toBeVisible();
  expect(await pickedCount(page)).toBe(0);
  expect(Number(await list.getAttribute("data-count"))).toBeGreaterThan(1);
  const row = list.locator(`[data-edge="${target}"]`);
  await expect(row).toHaveCount(1);
  await row.hover();
  await expect(viewport).toHaveAttribute(
    "data-edge-pick-hover",
    String(target),
  );
  await page.screenshot({ path: `${SHOTS}/after-select-other.png` });
  await row.click();
  await expect(list).toBeHidden();
  await expect(page.getByTestId(`edge-pick-${target}`)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Escape closes the list and leaves the command open.
  await page.keyboard.down("Alt");
  await page.mouse.click(near.x, near.y);
  await page.keyboard.up("Alt");
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(page.getByTestId("fillet-editor")).toBeVisible();
});

test("no re-frame after the first pick, and no orbit coast", async ({
  page,
}) => {
  test.setTimeout(600_000);
  await armRibFillet(page);
  const viewport = page.getByTestId("viewport");
  const root = ribRootEdges()[1];
  if (root === undefined) throw new Error("fixture");

  // Zoom well in on one rib, as the benchmark did to reach its roots, and
  // pick its top edge (the roots are behind the front wall from here).
  const RIB_TOP = 14;
  const at = await screenOfOcct(page, [root.x, 40, RIB_TOP]);
  await page.mouse.move(at.x, at.y);
  for (let i = 0; i < 4; i += 1) await page.mouse.wheel(0, -400);
  await waitForCameraStill(page, { timeoutMs: 90_000 });
  const before = await cameraPose(page);

  // Pick the first edge under the cursor; the preview appears, the view stays.
  const hover = await viewport.getAttribute("data-edge-pick-hover");
  const pick = await screenOfOcct(page, [root.x, 40, RIB_TOP]);
  await page.mouse.move(pick.x, pick.y);
  await expect(viewport).toHaveAttribute("data-edge-pick-hover", /\d+/);
  await page.mouse.click(pick.x, pick.y);
  await expect.poll(() => pickedCount(page)).toBe(1);
  await page.waitForTimeout(2_000);
  const after = await cameraPose(page);
  expect(
    Math.hypot(
      after.position[0] - before.position[0],
      after.position[1] - before.position[1],
      after.position[2] - before.position[2],
    ),
    `the view moved after the first pick (hover was ${hover})`,
  ).toBeLessThan(0.01);

  // ORBIT, then the camera is still the moment the hand lets go.
  const box = await emptyCorner(page);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 200, cy + 40, { steps: 4 });
  await page.mouse.up();
  const released = await cameraPose(page);
  await page.waitForTimeout(1_000);
  const later = await cameraPose(page);
  expect(
    Math.hypot(
      later.position[0] - released.position[0],
      later.position[1] - released.position[1],
      later.position[2] - released.position[2],
    ),
    "the camera kept coasting after the drag",
  ).toBeLessThan(0.01);
});

test("window and crossing box select in the part", async ({ page }) => {
  test.setTimeout(300_000);
  await armRibFillet(page);
  const box = await emptyCorner(page);
  const count = page.getByTestId("selected-count");

  // Empty canvas just outside the part's projected bounds.
  const part = await partBounds(page);
  const left = Math.max(box.x + 2, part.left - 25);
  const right = Math.min(box.x + box.width - 2, part.right + 25);
  const top = Math.max(box.y + 2, part.top - 25);
  const bottom = Math.min(box.y + box.height - 2, part.bottom + 25);

  // WINDOW, left to right round the whole part: every visible edge inside.
  await page.mouse.move(left, top);
  await page.mouse.down();
  await page.mouse.move((left + right) / 2, (top + bottom) / 2, { steps: 4 });
  await page.mouse.move(right, bottom, { steps: 4 });
  await expect(page.getByTestId("selection-box")).toHaveAttribute(
    "data-mode",
    "window",
  );
  await page.screenshot({ path: `${SHOTS}/after-box-window.png` });
  await page.mouse.up();
  await expect(page.getByTestId("selection-box")).toHaveCount(0);
  await expect.poll(() => pickedCount(page)).toBeGreaterThan(8);
  await waitForFrames(page, 2);
  const windowed = await pickedCount(page);
  await expect(count).toContainText(`${windowed} edges`);
  await page.getByTestId("fillet-pick-clear").click();

  // A window round only the left half takes fewer than a crossing of the
  // same box, which also takes the edges it cuts.
  const mid = (left + right) / 2;
  await page.mouse.move(left, top);
  await page.mouse.down();
  await page.mouse.move(mid, bottom, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId("selection-box")).toHaveCount(0);
  await waitForFrames(page, 2);
  const half = await pickedCount(page);
  await page.getByTestId("fillet-pick-clear").click();
  await expect.poll(() => pickedCount(page)).toBe(0);

  // The crossing has to START on empty canvas too: from the top edge's
  // middle, which is above the part.
  await page.mouse.move(mid, top);
  await page.mouse.down();
  await page.mouse.move(left, bottom, { steps: 6 });
  await expect(page.getByTestId("selection-box")).toHaveAttribute(
    "data-mode",
    "crossing",
  );
  await page.screenshot({ path: `${SHOTS}/after-box-crossing.png` });
  await page.mouse.up();
  await expect.poll(() => pickedCount(page)).toBeGreaterThan(half);
});

test("window and crossing box select in the sketch", async ({ page }) => {
  test.setTimeout(180_000);
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Sketch box");
  await page.goto(`/parts/${part.id}`);
  await page.getByTestId("new-sketch").click();
  await page.getByTestId("plane-XY").click();
  await expect(page.getByTestId("sketch-step")).toHaveText("On XY");
  await page.keyboard.press("r");
  await page.mouse.click(700, 420);
  await page.mouse.move(1000, 640);
  await page.mouse.click(1000, 640);
  await expect(page.getByTestId("sketch-save")).toContainText("4 entities");
  await page.keyboard.press("Escape");
  const readout = page.getByTestId("selection-readout");

  // Window round everything: the four lines.
  await page.mouse.move(640, 380);
  await page.mouse.down();
  await page.mouse.move(1060, 700, { steps: 6 });
  await page.mouse.up();
  await expect(readout).toContainText("4 ent");
  await page.keyboard.press("Escape");

  // Window round the left half: only the left line is wholly inside.
  await page.mouse.move(640, 380);
  await page.mouse.down();
  await page.mouse.move(850, 700, { steps: 6 });
  await page.mouse.up();
  await expect(readout).toContainText("1 ent");
  await page.keyboard.press("Escape");

  // The same box as a crossing: the left line and the two it cuts.
  await page.mouse.move(850, 380);
  await page.mouse.down();
  await page.mouse.move(640, 700, { steps: 6 });
  await page.screenshot({ path: `${SHOTS}/after-sketch-box-crossing.png` });
  await page.mouse.up();
  await expect(readout).toContainText("3 ent");
});
