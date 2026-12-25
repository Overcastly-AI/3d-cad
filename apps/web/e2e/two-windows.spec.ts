/**
 * TWO WINDOWS ON ONE PART KEEP EACH OTHER'S WORK.
 *
 * Window B is loaded, then window A changes the part. B's next write used to
 * take the newest version but the content B had read before: the server saw
 * nothing stale, and A's change was gone without a word.
 */
import type { BrowserContext } from "@playwright/test";

import { expect, type Locator, type Page, test } from "./fixtures";
import { showFeature } from "./partBrowser";
import { createFeature, rectangleSketch, SQUARE_20 } from "./partSeed";
import { createPartViaApi, seedSession, seedStoredSession } from "./support";

/** A part with two 20 mm cubes, open in two windows. */
async function openTwice(page: Page, context: BrowserContext) {
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, "Two windows");
  let version = 0;
  for (const [index, x] of [0, 30].entries()) {
    const sketch = await createFeature(page, account.token, part.id, {
      name: `Sketch${index + 1}`,
      feature: {
        type: "sketch",
        version: 1,
        params: index === 0 ? SQUARE_20 : rectangleSketch(x, 0, 20, 20),
      },
      expected_tree_version: version,
    });
    const extrude = await createFeature(page, account.token, part.id, {
      name: `Extrude${index + 1}`,
      feature: {
        type: "extrude",
        version: 1,
        params: {
          profile: { kind: "feature", feature_id: sketch.feature.id },
          distance_mm: 20,
          operation: "add",
          direction: "normal",
          merge: index === 0,
        },
      },
      expected_tree_version: sketch.tree_version,
    });
    version = extrude.tree_version;
  }
  const other = await context.newPage();
  await seedStoredSession(other, account.token, account.user);
  for (const window of [page, other]) {
    await window.goto(`/parts/${part.id}`);
    await expect(window.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 60_000,
    });
  }
  const read = async (path = "") => {
    const response = await page.request.get(`/api/v1/parts/${part.id}${path}`, {
      headers: { Authorization: `Bearer ${account.token}` },
    });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  return { other, read };
}

async function rename(window: Page, ordinal: number, name: string) {
  await window.getByTestId(`body-select-${ordinal}`).click({ button: "right" });
  await window.getByTestId("body-ctx-rename").click();
  const field = window.getByTestId(`body-rename-${ordinal}`);
  await field.fill(name);
  await field.press("Enter");
  await expect(window.getByTestId(`body-select-${ordinal}`)).toContainText(
    name,
    { timeout: 30_000 },
  );
}

test("both windows' body names stay", async ({ page, context }) => {
  const { other, read } = await openTwice(page, context);
  const names = async () =>
    ((await read()).body_names as { name: string }[])
      .map((entry) => entry.name)
      .sort();
  await rename(page, 0, "Post");
  await expect.poll(names, { timeout: 30_000 }).toEqual(["Post"]);
  await rename(other, 1, "Rib");
  // A name shows at once; its save follows.
  await expect.poll(names, { timeout: 30_000 }).toEqual(["Post", "Rib"]);
  // And the window that was behind now shows the other's name.
  await expect(other.getByTestId("body-select-0")).toContainText("Post");
});

test("a feature another window changed is not saved over unasked", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const { other, read } = await openTwice(page, context);
  const depth = async () => {
    const { features } = await read("/features");
    return features[1].feature.params.distance_mm as number;
  };
  const edit = async (window: Page, value: string): Promise<Locator> => {
    await window.getByTestId("feature-select-1").dblclick();
    await window.getByTestId("extrude-distance").fill(value);
    const ok = window.getByTestId("extrude-submit");
    await ok.click();
    return ok;
  };
  await edit(page, "30");
  await expect(page.getByTestId("extrude-editor")).toBeHidden({
    timeout: 30_000,
  });
  expect(await depth()).toBe(30);

  const ok = await edit(other, "25");
  await expect(other.getByTestId("extrude-error")).toContainText(
    "changed after you opened it",
    { timeout: 30_000 },
  );
  expect(await depth()).toBe(30);
  // Told, and pressing OK again: that is the user's decision.
  await ok.click();
  await expect(other.getByTestId("extrude-editor")).toBeHidden({
    timeout: 30_000,
  });
  expect(await depth()).toBe(25);
});

test("a sketch another window changed is not saved over unasked", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const { other, read } = await openTwice(page, context);
  const sketch = async () =>
    JSON.stringify((await read("/features")).features[0].feature.params);
  const before = await sketch();
  // Both windows have it open, and each drags a corner's dimension its own way.
  const widen = async (window: Page, value: string) => {
    const glyph = window
      .locator('[data-testid^="glyph-"][data-kind="distance"]')
      .first();
    await glyph.click();
    const input = window.getByTestId("dimension-input");
    await input.fill(value);
    await input.press("Enter");
  };
  for (const window of [page, other]) {
    await (await showFeature(window, 0)).dblclick();
    await expect(window.getByTestId("sketch-strip")).toBeVisible();
  }
  await widen(page, "24");
  await expect.poll(sketch, { timeout: 30_000 }).not.toBe(before);
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0, {
    timeout: 30_000,
  });
  const theirs = await sketch();

  await widen(other, "28");
  await expect(other.getByTestId("sketch-save-error")).toContainText(
    "changed in another window",
    { timeout: 30_000 },
  );
  expect(await sketch()).toBe(theirs);
  // Saving the sketch anyway replaces it.
  await other.getByTestId("sketch-save").click();
  await expect(other.getByTestId("sketch-strip")).toHaveCount(0, {
    timeout: 30_000,
  });
  expect(await sketch()).not.toBe(theirs);
});
