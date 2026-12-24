/**
 * RIB-WEB (benchmark 2026-12, enclosure step 8): "sketch one line and use the
 * Rib or Web command with a thickness". An enclosure gets a gusset from one
 * line and a crossing grid of ribs from four, each drawn SHORT of the walls,
 * through the menu, the command search, the live preview and an edit.
 *
 * The part is a 120 x 80 x 35 box shelled to 2 mm, open at the top: its cavity
 * is x 2..118, y 2..78, floor z = 2. By hand:
 *
 *   shell    120*80*35 - 116*76*33                = 45072
 *   gusset   the line (15, 2) to (2, 20) in a plane y = const closes a right
 *            triangle with the wall and the floor: 13 * 18 / 2 = 117 mm^2
 *   grid     three lines across (76 long) and one along (116 long, less the
 *            three it crosses), 1.2 thick, z = 14 down to the floor at 2
 *   draft    the same grid, w = 1.2 + 2h tan(2 deg) wide at a depth h: its
 *            section w (3 * 76 + 116) - 3 w^2 is quadratic in h, so Simpson's
 *            rule over the 12 mm is exact
 */
import { installSceneProbe, waitForCameraStill } from "./invariants";
import { expect, test, type Page } from "./fixtures";
import { createFeature, rectangleSketch } from "./partSeed";
import { createPartViaApi, SCREENSHOT_DIR, seedSession } from "./support";

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

const SHOTS = `${SCREENSHOT_DIR}/rib`;
const SHELL = 120 * 80 * 35 - 116 * 76 * 33;
const GUSSET_AREA = (13 * 18) / 2;
const GRID = 1.2 * 12 * (3 * 76 + 116 - 3 * 1.2);

/** The drafted grid's volume, from its width at the top and at the floor. */
function draftedGrid(top: number, foot: number): number {
  const section = (w: number) => w * (3 * 76 + 116) - 3 * w * w;
  return (
    (12 * (section(top) + 4 * section((top + foot) / 2) + section(foot))) / 6
  );
}
/** What 2 degrees on both sides adds to the width over the 12 mm. */
const SPREAD = 2 * 12 * Math.tan((2 * Math.PI) / 180);

const line = (id: string, a: [number, number], b: [number, number]) => ({
  id,
  kind: "line",
  start: { x: a[0], y: a[1] },
  end: { x: b[0], y: b[1] },
});

interface Part {
  id: string;
  token: string;
}

async function seedEnclosure(page: Page): Promise<Part> {
  await installSceneProbe(page);
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Ribbed enclosure");
  let version = 0;
  const add = async (name: string, type: string, params: unknown) => {
    const made = await createFeature(page, token, part.id, {
      name,
      feature: { type, version: 1, params },
      expected_tree_version: version,
    });
    version = made.tree_version;
    return made.feature.id;
  };
  const ref = (id: string) => ({ kind: "feature", feature_id: id });
  const outline = await add(
    "Outline",
    "sketch",
    rectangleSketch(0, 0, 120, 80),
  );
  const box = await add("Box", "extrude", {
    profile: ref(outline),
    distance_mm: 35,
    operation: "add",
    direction: "normal",
  });
  await add("Shell1", "shell", {
    thickness_mm: 2,
    faces: {
      kind: "faces",
      refs: [
        {
          kind: "subshape",
          feature_id: box,
          subshape_type: "face",
          selector: {
            selector_version: 1,
            signature: {
              subshape_type: "face",
              surface: "plane",
              area_mm2: 9600,
              centroid: { x: 60, y: 40, z: 35 },
              normal: { x: 0, y: 0, z: 1 },
            },
          },
        },
      ],
    },
  });
  const top = await add("Rib top", "datum", {
    base: "XY",
    offset_mm: 14,
    flip: false,
  });
  await add("Grid", "sketch", {
    plane: ref(top),
    entities: [
      line("a", [30, 30], [30, 50]),
      line("b", [60, 30], [60, 50]),
      line("c", [90, 30], [90, 50]),
      line("d", [20, 40], [100, 40]),
    ],
    constraints: [],
  });
  const side = await add("Gusset plane", "datum", {
    base: "XZ",
    // XZ's normal is -Y, so this is y = +20.
    offset_mm: -20,
    flip: false,
  });
  await add("Slope", "sketch", {
    plane: ref(side),
    // Two thirds of the hypotenuse: both ends stop short of the box.
    entities: [line("s", [4.6, 16.4], [12.4, 5.6])],
    constraints: [],
  });
  return { id: part.id, token };
}

async function apiVolume(page: Page, part: Part): Promise<number> {
  const response = await page.request.post(
    `/api/v1/parts/${part.id}/evaluate`,
    { data: {}, headers: { Authorization: `Bearer ${part.token}` } },
  );
  expect(response.ok(), await response.text()).toBe(true);
  const body = (await response.json()) as { properties: { volume: number } };
  return body.properties.volume;
}

/** The volume of the rib drawn over the part, or NaN with none drawn. */
async function previewed(page: Page): Promise<number> {
  const stamp = await page
    .getByTestId("viewport")
    .getAttribute("data-rib-preview-volume");
  return stamp === null ? Number.NaN : Number(stamp);
}

async function expectPreview(page: Page, volume: number): Promise<void> {
  await expect
    .poll(() => previewed(page), { timeout: 30_000 })
    .toBeCloseTo(volume, 3);
}

async function waitSolved(page: Page): Promise<void> {
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 90_000,
  });
}

/** Orbit up until the enclosure's floor shows, for the screenshots. */
async function lookInside(page: Page): Promise<void> {
  await page.mouse.move(860, 170);
  await page.mouse.down();
  await page.mouse.move(860, 225, { steps: 8 });
  await page.mouse.up();
  await waitForCameraStill(page);
}

test("a gusset and a crossing web grow from short lines to the walls and the floor", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const part = await seedEnclosure(page);
  await page.goto(`/parts/${part.id}`);
  await waitSolved(page);
  expect(await apiVolume(page, part)).toBeCloseTo(SHELL, 3);

  // Create > Rib opens on the latest open sketch, with the rib already drawn.
  await page.getByTestId("create-more").click();
  await page.getByTestId("new-rib").click();
  const editor = page.getByTestId("rib-editor");
  await expect(editor).toBeVisible();
  await expect(
    page.getByTestId("rib-sketch").locator("option:checked"),
  ).toHaveText("Slope");
  await expect(page.getByTestId("rib-thickness")).toBeFocused();
  await expectPreview(page, GUSSET_AREA * 3);
  await page.getByTestId("rib-thickness").fill("1.5");
  await expectPreview(page, GUSSET_AREA * 1.5);

  // Flipped, it grows up out of the open top: refused before it is written.
  await page.getByTestId("rib-flip").click();
  await expect(page.getByTestId("rib-error")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("rib-submit")).toBeDisabled();
  await expect.poll(() => previewed(page)).toBeNaN();
  await page.getByTestId("rib-flip").click();
  await expectPreview(page, GUSSET_AREA * 1.5);
  await expect(page.getByTestId("rib-error")).toHaveCount(0);

  await page.getByTestId("rib-thickness").press("Enter");
  await expect(editor).toHaveCount(0);
  await waitSolved(page);
  await expect(page.getByTestId("feature-row").last()).toContainText("Rib1");
  expect(await apiVolume(page, part)).toBeCloseTo(SHELL + GUSSET_AREA * 1.5, 3);

  // The command search knows it by its other name. Escape writes nothing.
  await page.keyboard.press("/");
  await page.getByTestId("command-search-input").fill("gusset");
  await page.keyboard.press("Enter");
  await expect(editor).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);
  await expect(page.getByTestId("feature-row").last()).toContainText("Rib1");

  // The crossing lines as one Web.
  await page.getByTestId("create-more").click();
  await page.getByTestId("new-rib").click();
  // Slope is taken, so the command moves on to the sketch still unused.
  await expect(
    page.getByTestId("rib-sketch").locator("option:checked"),
  ).toHaveText("Grid");
  await page.getByTestId("rib-direction-normal").click();
  await page.getByTestId("rib-thickness").fill("1.2");
  await expectPreview(page, GRID);
  await lookInside(page);
  await page.screenshot({ path: `${SHOTS}/web-editor-preview-1280.png` });
  await page.getByTestId("rib-submit").click();
  await expect(editor).toHaveCount(0);
  await waitSolved(page);
  await expect(page.getByTestId("feature-row").last()).toContainText("Web1");
  expect(await apiVolume(page, part)).toBeCloseTo(
    SHELL + GUSSET_AREA * 1.5 + GRID,
    3,
  );
  await waitForCameraStill(page);
  await page.screenshot({ path: `${SHOTS}/enclosure-with-ribs-1280.png` });

  // Edit in place: the stored values come back and the rebuild follows.
  await page.getByTestId("feature-select-7").dblclick();
  await expect(editor).toContainText("Edit rib");
  await expect(page.getByTestId("rib-thickness")).toHaveValue("1.5");
  await expectPreview(page, GUSSET_AREA * 1.5);
  await page.getByTestId("rib-thickness").fill("2");
  await expectPreview(page, GUSSET_AREA * 2);
  await page.getByTestId("rib-thickness").press("Enter");
  await expect(editor).toHaveCount(0);
  await waitSolved(page);
  expect(await apiVolume(page, part)).toBeCloseTo(
    SHELL + GUSSET_AREA * 2 + GRID,
    3,
  );
});

test("in an inch document a rib is typed, drawn, built and reopened in inches", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const part = await seedEnclosure(page);
  await page.goto(`/parts/${part.id}`);
  await waitSolved(page);
  const unit = page.getByTestId("document-unit-select");
  await unit.selectOption("in");
  await expect(unit).toHaveValue("in", { timeout: 30_000 });
  await waitSolved(page);

  // 1/8 in is 3.175 mm. Enter comes straight after the typing, before the
  // preview can have answered: it waits for the kernel's word, then creates.
  await page.getByTestId("create-more").click();
  await page.getByTestId("new-rib").click();
  const editor = page.getByTestId("rib-editor");
  await page.getByTestId("rib-thickness").fill("0.125");
  await page.getByTestId("rib-thickness").press("Enter");
  await expect(editor).toHaveCount(0, { timeout: 30_000 });
  await waitSolved(page);
  const gusset = GUSSET_AREA * 3.175;
  expect(await apiVolume(page, part)).toBeCloseTo(SHELL + gusset, 3);

  // A web 0.05 in thick (1.27 mm) and 1/4 in deep (6.35 mm), off the floor.
  await page.getByTestId("create-more").click();
  await page.getByTestId("new-rib").click();
  await page.getByTestId("rib-direction-normal").click();
  await page.getByTestId("rib-extent-depth").click();
  await page.getByTestId("rib-depth").fill("0.25");
  await page.getByTestId("rib-thickness").fill("0.05");
  const web = 1.27 * 6.35 * (3 * 76 + 116 - 3 * 1.27);
  await expectPreview(page, web);
  await page.getByTestId("rib-submit").click();
  await expect(editor).toHaveCount(0);
  await waitSolved(page);
  expect(await apiVolume(page, part)).toBeCloseTo(SHELL + gusset + web, 3);

  // Reopened, the stored millimetres read back as the inches typed.
  await page.getByTestId("feature-select-8").dblclick();
  await expect(editor).toContainText("Edit web");
  await expect(page.getByTestId("rib-thickness")).toHaveValue("0.05");
  await expect(page.getByTestId("rib-depth")).toHaveValue("0.25");
  await page.getByTestId("rib-cancel").click();

  // A fast Enter on a rib the kernel refuses: the reason, and nothing written.
  await page.getByTestId("feature-select-7").dblclick();
  await expect(page.getByTestId("rib-thickness")).toHaveValue("0.125");
  await page.getByTestId("rib-flip").click();
  await page.getByTestId("rib-thickness").press("Enter");
  await expect(page.getByTestId("rib-error")).toBeVisible({ timeout: 30_000 });
  await expect(editor).toBeVisible();
  expect(await apiVolume(page, part)).toBeCloseTo(SHELL + gusset + web, 3);
});

test("a web for a moulded part takes its draft in the same dialog", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const part = await seedEnclosure(page);
  await page.goto(`/parts/${part.id}`);
  await waitSolved(page);
  await page.getByTestId("create-more").click();
  await page.getByTestId("new-rib").click();
  const editor = page.getByTestId("rib-editor");
  await page.getByTestId("rib-sketch").selectOption({ label: "Grid" });
  await page.getByTestId("rib-direction-normal").click();
  await page.getByTestId("rib-thickness").fill("1.2");
  // Without a draft there is one thickness, so nothing to choose.
  await expect(page.getByTestId("rib-draft")).toHaveValue("0");
  await expect(page.getByTestId("rib-thickness-at-top")).toHaveCount(0);
  await expectPreview(page, GRID);

  await page.getByTestId("rib-draft").fill("2");
  await expectPreview(page, draftedGrid(1.2, 1.2 + SPREAD));
  await page.getByTestId("rib-thickness-at-base").click();
  await expectPreview(page, draftedGrid(1.2 - SPREAD, 1.2));

  // 5 degrees leaves no top: refused, with what to change.
  await page.getByTestId("rib-draft").fill("5");
  await expect(page.getByTestId("rib-error")).toContainText(
    "Use a draft under 2.86 degrees",
    { timeout: 30_000 },
  );
  await expect(page.getByTestId("rib-submit")).toBeDisabled();
  await page.getByTestId("rib-draft").fill("2");
  await page.getByTestId("rib-thickness-at-top").click();
  await expectPreview(page, draftedGrid(1.2, 1.2 + SPREAD));
  await lookInside(page);
  await page.screenshot({ path: `${SHOTS}/web-draft-editor-1280.png` });

  await page.getByTestId("rib-draft").press("Enter");
  await expect(editor).toHaveCount(0);
  await waitSolved(page);
  expect(await apiVolume(page, part)).toBeCloseTo(
    SHELL + draftedGrid(1.2, 1.2 + SPREAD),
    3,
  );
  await waitForCameraStill(page);
  await page.screenshot({ path: `${SHOTS}/web-draft-finished-1280.png` });

  // Reopened, the draft and where the thickness is measured come back.
  await page.getByTestId("feature-row").last().dblclick();
  await expect(editor).toContainText("Edit web");
  await expect(page.getByTestId("rib-draft")).toHaveValue("2");
  await expect(page.getByTestId("rib-thickness-at-top")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
