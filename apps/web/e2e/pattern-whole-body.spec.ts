/**
 * "This body" right after a cut is the whole body (PATTERN-BODY-AFTER-CUT,
 * docs/RESEARCH.md §42). A stored pattern or mirror keeps copying the cut, says
 * so in its editor, and can be switched over there.
 *
 * The plate is 40 x 40 x 10, x 0..40 and y -20..20, with an r4 hole at (10,10).
 */
import { expect, test, type Page } from "./fixtures";
import { showFeature } from "./partBrowser";
import { createFeature } from "./partSeed";
import { circles, rectangle, sketchFeature, solidViaApi } from "./patternFlow";
import { SCREENSHOT_DIR, seedSession } from "./support";

test.use({ viewport: { width: 1280, height: 800 } });
test.describe.configure({ timeout: 180_000 });

const PLATE = 16_000;
const BORE = Math.PI * 16 * 10;
/** x 0..60: the copy's hole lies in the first plate, which fills it. */
const ROW_WHOLE = 24_000 - BORE;
/** The plate is its own mirror image, so each hole is filled by the other side. */
const MIRROR_WHOLE = PLATE;
/** The older rule, for both: a second hole, and no more metal. */
const CUT_COPIED = PLATE - 2 * BORE;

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

async function seedPlate(page: Page, name: string) {
  const { token } = await seedSession(page);
  const partId = await solidViaApi(page, token, name, [
    { entities: rectangle(0, -20, 40, 20), depth: 10 },
  ]);
  const add = (
    feature: unknown,
    featureName: string,
    expected_tree_version: number,
  ) =>
    createFeature(page, token, partId, {
      name: featureName,
      feature,
      expected_tree_version,
    });
  const sketch = await add(
    sketchFeature(circles(4, [{ x: 10, y: 10 }])),
    "Sketch2",
    2,
  );
  const cut = await add(
    {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketch.feature.id },
        distance_mm: 10,
        operation: "cut",
        direction: "normal",
      },
    },
    "Cut1",
    sketch.tree_version,
  );
  return { partId, add, version: cut.tree_version };
}

/** Click *submit* and return the scope the editor wrote. */
async function savedScope(page: Page, submit: string): Promise<unknown> {
  const write = page.waitForRequest(
    (request) =>
      /\/parts\/[^/]+\/features/.test(request.url()) &&
      ["POST", "PATCH", "PUT"].includes(request.method()) &&
      request.postData()?.includes('"scope"') === true,
  );
  await page.getByTestId(submit).click();
  const body = (await write).postDataJSON() as {
    feature: { params: { scope: unknown } };
  };
  return body.feature.params.scope;
}

test("a new pattern and a new mirror of This body copy the whole body", async ({
  page,
}) => {
  const { partId } = await seedPlate(page, "New body copies");
  await page.goto(`/parts/${partId}`);
  await expectVolume(page, PLATE - BORE);

  await page.getByTestId("new-pattern").click();
  await page.getByTestId("pattern-scope-body").click();
  await expect(page.getByTestId("pattern-scope-older")).toHaveCount(0);
  await page.getByTestId("pattern-spacing").fill("20");
  await page.getByTestId("pattern-count").fill("2");
  expect(await savedScope(page, "pattern-submit")).toEqual({
    kind: "body",
    whole: true,
  });
  await expectVolume(page, ROW_WHOLE);

  // The latest cut is still Cut1; the older rule would have mirrored that.
  await page.getByTestId("new-mirror").click();
  await page.getByTestId("mirror-scope-body").click();
  await page.getByTestId("mirror-plane-XZ").click();
  expect(await savedScope(page, "mirror-submit")).toEqual({
    kind: "body",
    whole: true,
  });
  await expectVolume(page, 24_000);
});

for (const { verb, params, whole } of [
  {
    verb: "pattern",
    params: {
      pattern: {
        kind: "linear",
        direction: { x: 1, y: 0, z: 0 },
        spacing_mm: 20,
        count: 2,
      },
    },
    whole: ROW_WHOLE,
  },
  {
    verb: "mirror",
    params: { plane: { kind: "datum_plane", plane: "XZ" } },
    whole: MIRROR_WHOLE,
  },
]) {
  test(`a stored ${verb} says it copies the cut, and can be switched`, async ({
    page,
  }) => {
    const { partId, add, version } = await seedPlate(page, `Stored ${verb}`);
    await add(
      {
        type: verb,
        version: 1,
        params: { ...params, scope: { kind: "body" } },
      },
      "Copy1",
      version,
    );
    await page.goto(`/parts/${partId}`);
    await expectVolume(page, CUT_COPIED);

    const open = async () => {
      await (await showFeature(page, 4)).dblclick();
      await expect(page.getByTestId(`${verb}-editor`)).toBeVisible();
    };
    const older = page.getByTestId(`${verb}-scope-older`);
    const note = page.getByTestId(`${verb}-scope-note`);

    await open();
    await expect(older).toHaveAttribute("aria-pressed", "true");
    await expect(note).toContainText("Cut1's cut");
    // The cut itself stays on offer by name.
    await expect(page.getByTestId(`${verb}-scope-features`)).toHaveText("Cut1");
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/${verb}-scope-older.png`,
    });

    // A Save that leaves the row alone keeps the older rule and the shape.
    expect(await savedScope(page, `${verb}-submit`)).toEqual({ kind: "body" });
    await expect(page.getByTestId(`${verb}-editor`)).toHaveCount(0);
    await expectVolume(page, CUT_COPIED);

    await open();
    await page.getByTestId(`${verb}-scope-body`).click();
    await expect(note).toContainText("the whole body and joins");
    if (verb === "pattern") {
      // The preview turns from the hole to the plate.
      await expect(page.getByTestId("viewport")).toHaveAttribute(
        "data-pattern-ghost-segments",
        /\d+/,
      );
    }
    expect(await savedScope(page, `${verb}-submit`)).toEqual({
      kind: "body",
      whole: true,
    });
    await expectVolume(page, whole);

    // Switched, it is like any new one.
    await open();
    await expect(older).toHaveCount(0);
    await expect(page.getByTestId(`${verb}-scope-body`)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
}
