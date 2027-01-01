/**
 * A hole's drill point and its "To" extent (HOLE-DRILL-POINT, docs/RESEARCH.md
 * §43), through the real stack.
 *
 * The part is a step: 60 x 25 in plan, 20 high for x 0..40 and 8 high beyond, so a
 * hole from the top face To the step's face (or to one of its corners) is 12 deep.
 */
import { expect, test, type Page } from "./fixtures";
import { viewportStamp } from "./gaugeProbe";
import { showFeature } from "./partBrowser";
import { createFeature } from "./partSeed";
import { rectangle, solidViaApi } from "./patternFlow";
import { clickHoleRim, seedSession } from "./support";

const SHOTS = process.env["HOLE_SHOTS"];

test.use({
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: SHOTS === undefined ? 1 : 2,
});
test.describe.configure({ timeout: 240_000 });

const STEP = 40 * 25 * 20 + 20 * 25 * 8;
/** What a hole of radius `r` removes: `depth` to the shoulder, then the point. */
const drilled = (r: number, depth: number, angle: number) =>
  Math.PI * r * r * (depth + r / Math.tan((angle * Math.PI) / 360) / 3);

async function expectVolume(page: Page, mm3: number): Promise<void> {
  await expect
    .poll(
      async () => {
        const text = await page.getByTestId("prop-volume").innerText();
        return Number(/[\d,]+(?:\.\d+)?/.exec(text)?.[0].replace(/,/g, ""));
      },
      { timeout: 45_000 },
    )
    .toBeCloseTo(mm3, -1);
}

async function seedStep(page: Page, name: string) {
  const { token } = await seedSession(page);
  const partId = await solidViaApi(page, token, name, [
    { entities: rectangle(0, 0, 60, 25), depth: 8 },
    { entities: rectangle(0, 0, 40, 25), depth: 20 },
  ]);
  return { token, partId };
}

/** Click the planar face whose centroid is at height `z` (and nowhere else). */
async function pickFaceAt(page: Page, z: number): Promise<void> {
  const nodes = page.locator('[data-testid^="plane-pick-face-"]');
  await expect(nodes.first()).toBeVisible({ timeout: 30_000 });
  const labels = await nodes.evaluateAll((all) =>
    all.map((node) => node.getAttribute("aria-label") ?? ""),
  );
  const at = labels.findIndex((label) => {
    const numbers = label.match(/-?\d+(?:\.\d+)?/g) ?? [];
    return Number(numbers.at(-1)) === z;
  });
  expect(at, labels.join(" | ")).toBeGreaterThanOrEqual(0);
  await nodes.nth(at).click();
}

/** Click *submit* and return the depth the editor wrote. */
async function savedDepth(page: Page): Promise<Record<string, unknown>> {
  const write = page.waitForRequest(
    (request) =>
      /\/parts\/[^/]+\/features/.test(request.url()) &&
      ["POST", "PATCH", "PUT"].includes(request.method()) &&
      request.postData()?.includes('"depth"') === true,
  );
  await page.getByTestId("hole-submit").click();
  const body = (await write).postDataJSON() as {
    feature: { params: { depth: Record<string, unknown> } };
  };
  return body.feature.params.depth;
}

test("drill to a vertex, then to a face, with a drill point", async ({
  page,
}) => {
  const { partId } = await seedStep(page, "Stepped block");
  await page.goto(`/parts/${partId}`);
  await expectVolume(page, STEP);

  await page.getByTestId("new-hole").click();
  await pickFaceAt(page, 20);
  await page.getByTestId("hole-diameter").fill("8");

  // A new blind hole has the standard drill point, past the typed depth.
  await page.getByTestId("hole-depth-blind").click();
  await expect(page.getByTestId("hole-tip-angle")).toHaveValue("118");
  await expect(page.getByTestId("hole-depth-gauge-handle")).toBeVisible();
  await expect
    .poll(() => viewportStamp(page, "hole-tip-mm"))
    .toBeCloseTo(4 / Math.tan((59 * Math.PI) / 180), 1);

  // To: nothing to create until something is picked.
  await page.getByTestId("hole-depth-to").click();
  await expect(page.getByTestId("hole-submit")).toBeDisabled();
  await page.getByTestId("hole-to-vertex-pick").click();
  await page
    .locator(
      '[data-testid^="hole-to-vertex-"][aria-label*="60.00, 0.00, 8.00"]',
    )
    .click();
  await expect(page.getByTestId("hole-to")).toContainText(
    "Vertex at 60.00, 0.00, 8.00 mm",
  );
  await expect
    .poll(() => viewportStamp(page, "hole-depth-plane-mm"))
    .toBeCloseTo(12, 2);
  // Its depth is the vertex's to say: drawn, with no handle to pull.
  await expect(page.getByTestId("hole-depth-gauge-handle")).toHaveCount(0);
  const toVertex = await savedDepth(page);
  expect(toVertex).toMatchObject({
    kind: "to",
    target: { kind: "vertex" },
    tip_angle_deg: 118,
  });
  await expectVolume(page, STEP - drilled(4, 12, 118));

  // Edit it to end at the step's face instead: the same depth, another angle.
  await (await showFeature(page, 4)).dblclick();
  await expect(page.getByTestId("hole-to")).toContainText("Vertex at");
  await page.getByTestId("hole-to-pick").click();
  await pickFaceAt(page, 8);
  await expect(page.getByTestId("hole-to-face")).toBeVisible();
  await page.getByTestId("hole-tip-angle").fill("90");
  await expect.poll(() => viewportStamp(page, "hole-tip-mm")).toBeCloseTo(4, 2);
  if (SHOTS !== undefined)
    await page.screenshot({ path: `${SHOTS}/editor.png` });
  expect(await savedDepth(page)).toMatchObject({
    kind: "to",
    target: { kind: "subshape", subshape_type: "face" },
    tip_angle_deg: 90,
  });
  await expectVolume(page, STEP - drilled(4, 12, 90));
});

/** The signature of the top face at `z`, for a hole made through the API. */
const topFace = (featureId: string) => ({
  kind: "subshape",
  feature_id: featureId,
  subshape_type: "face",
  selector: {
    selector_version: 1,
    signature: {
      normal: { x: 0, y: 0, z: 1 },
      centroid: { x: 20, y: 12.5, z: 20 },
      area_mm2: 1000,
    },
  },
});

async function seedHole(page: Page, name: string, depth: object) {
  const { token, partId } = await seedStep(page, name);
  const headers = { Authorization: `Bearer ${token}` };
  const tree = await page.request.get(`/api/v1/parts/${partId}/features`, {
    headers,
  });
  const { features } = (await tree.json()) as { features: { id: string }[] };
  await createFeature(page, token, partId, {
    name: "Hole1",
    feature: {
      type: "hole",
      version: 1,
      params: {
        face: topFace(features.at(-1)?.id ?? ""),
        position: { x: 20, y: 12.5, z: 20 },
        diameter_mm: 8,
        depth,
      },
    },
    expected_tree_version: 4,
  });
  return partId;
}

test("a hole stored before drill points stays flat until it is changed", async ({
  page,
}) => {
  const depth = { kind: "blind", depth_mm: 12 };
  const partId = await seedHole(page, "Stored flat hole", depth);
  await page.goto(`/parts/${partId}`);
  await expectVolume(page, STEP - Math.PI * 16 * 12);

  await (await showFeature(page, 4)).dblclick();
  await expect(page.getByTestId("hole-bottom-flat")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(page.getByTestId("hole-tip-angle")).toHaveCount(0);
  await page.getByTestId("hole-diameter").fill("10");
  expect(await savedDepth(page)).toEqual(depth);
  await expectVolume(page, STEP - Math.PI * 25 * 12);

  await (await showFeature(page, 4)).dblclick();
  await page.getByTestId("hole-bottom-angled").click();
  expect(await savedDepth(page)).toEqual({ ...depth, tip_angle_deg: 118 });
  await expectVolume(page, STEP - drilled(5, 12, 118));
});

test("a section cuts the drill point and the callout reads the shoulder", async ({
  page,
}) => {
  const partId = await seedHole(page, "Drilled step", {
    kind: "blind",
    depth_mm: 12,
    tip_angle_deg: 118,
  });
  await page.goto("/drawings");
  await page.getByTestId("create-drawing-name").fill("Drilled step");
  await page.getByTestId("create-drawing-submit").click();
  await page
    .getByTestId("drawing-row")
    .first()
    .getByTestId("drawing-open")
    .click();
  await page.getByTestId("drawing-part-select").selectOption(partId);
  await page.getByTestId("drawing-autolayout").click();
  await expect(page.getByTestId("drawing-sheet")).toBeVisible({
    timeout: 30_000,
  });
  await clickHoleRim(
    page
      .locator(
        '[data-testid="drawing-pick-edge"][data-view="top"][data-primitive="circle"]',
      )
      .first(),
  );
  await page.getByTestId("dimension-type-hole_callout").click();
  await page.keyboard.press("Enter");
  await expect(
    page.locator(
      '[data-testid="drawing-dimension"][data-dimension-value="Ø8 x 12 DEEP"]',
    ),
  ).toHaveCount(1, { timeout: 30_000 });

  const centre = await page
    .locator('[data-testid="drawing-pick-centre"][data-view="top"]')
    .first()
    .boundingBox();
  if (centre === null) throw new Error("the hole has no center mark to pick");
  const x = centre.x + centre.width / 2;
  const y = centre.y + centre.height / 2;
  await page.getByTestId("drawing-section-tool").click();
  await expect(page.getByTestId("section-line-tool")).toBeVisible();
  await page.mouse.move(x + 1, y + 1);
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(x + 60, y + 2, { steps: 4 });
  await expect(page.getByTestId("section-line-preview")).toHaveCount(1);
  await page.mouse.down();
  await page.mouse.up();
  const section = page.locator(
    '[data-testid="drawing-view"][data-view="section"]',
  );
  await expect(section).toHaveAttribute("data-view-error", "false", {
    timeout: 30_000,
  });
  await expect(section.getByTestId("drawing-hatch")).toHaveCount(1);
  if (SHOTS !== undefined) {
    await page.mouse.move(20, 780);
    await page.screenshot({ path: `${SHOTS}/section.png` });
  }
});
