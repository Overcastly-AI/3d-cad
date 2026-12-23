import { expect, test, type Page } from "./fixtures";

import {
  createPartViaApi,
  distinctCanvasColors,
  SCREENSHOT_DIR,
  seedSession,
} from "./support";

/**
 * Feature dialogs: Enter, defaults and placement (benchmark 2026-12 item 13).
 * Real stack, no mocks. The point of every test is the keyboard path a working
 * engineer uses between viewport picks, so the mouse only ever touches the
 * viewport (or the one control under test), never the OK button.
 *
 *  - Enter creates after a viewport pick, though focus sits on the pick mark.
 *  - A shortcut pressed right after a create opens its command, and Hole opens
 *    on the last Ø it drilled.
 *  - One Hole takes several drill points.
 *  - Delete removes the selected feature.
 *  - Draft sits on the Modify band and previews the drafted body.
 *  - Fillet's dialog keeps its seat when Pick edges is chosen.
 */

const SHOTS = `${SCREENSHOT_DIR}/feature-dialogs`;

/** A 20×20 rectangle fixed at the origin on XY — a clean 20 mm cube extruded. */
const SQUARE_20 = {
  plane: { kind: "datum_plane", plane: "XY" },
  entities: [
    { id: "e1", kind: "line", start: { x: 0, y: 0 }, end: { x: 20, y: 0 } },
    { id: "e2", kind: "line", start: { x: 20, y: 0 }, end: { x: 20, y: 20 } },
    { id: "e3", kind: "line", start: { x: 20, y: 20 }, end: { x: 0, y: 20 } },
    { id: "e4", kind: "line", start: { x: 0, y: 20 }, end: { x: 0, y: 0 } },
  ],
  constraints: [
    {
      kind: "coincident",
      a: { entity: "e1", point: "end" },
      b: { entity: "e2", point: "start" },
    },
    {
      kind: "coincident",
      a: { entity: "e2", point: "end" },
      b: { entity: "e3", point: "start" },
    },
    {
      kind: "coincident",
      a: { entity: "e3", point: "end" },
      b: { entity: "e4", point: "start" },
    },
    {
      kind: "coincident",
      a: { entity: "e4", point: "end" },
      b: { entity: "e1", point: "start" },
    },
    { kind: "horizontal", entity: "e1" },
    { kind: "vertical", entity: "e2" },
    { kind: "horizontal", entity: "e3" },
    { kind: "vertical", entity: "e4" },
    { kind: "distance", entity: "e1", value_mm: 20 },
    { kind: "distance", entity: "e2", value_mm: 20 },
    { kind: "fixed", point: { entity: "e1", point: "start" } },
  ],
};

async function createFeature(
  page: Page,
  token: string,
  partId: string,
  body: unknown,
): Promise<{ feature: { id: string }; tree_version: number }> {
  const response = await page.request.post(`/api/v1/parts/${partId}/features`, {
    data: body,
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok()) {
    throw new Error(
      `e2e create feature failed: ${response.status()} ${await response.text()}`,
    );
  }
  return (await response.json()) as {
    feature: { id: string };
    tree_version: number;
  };
}

/** Seed a part whose body is a 20 mm cube at the origin, and open it. */
async function openCubePart(page: Page, name: string): Promise<string> {
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, name);
  const sketch = await createFeature(page, account.token, part.id, {
    name: "Sketch1",
    feature: { type: "sketch", version: 1, params: SQUARE_20 },
    expected_tree_version: 0,
  });
  await createFeature(page, account.token, part.id, {
    name: "Extrude1",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketch.feature.id },
        distance_mm: 20,
        operation: "add",
        direction: "normal",
      },
    },
    expected_tree_version: sketch.tree_version,
  });
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("prop-volume")).toContainText("8,000", {
    timeout: 30_000,
  });
  await expect
    .poll(() => distinctCanvasColors(page), { timeout: 20_000 })
    .toBeGreaterThan(24);
  return part.id;
}

/** Click the top face (z = 20) mark of the cube, read from its accessible name. */
async function clickTopFace(page: Page): Promise<void> {
  const nodes = page.locator('[data-testid^="plane-pick-face-"]');
  await expect(nodes).toHaveCount(6, { timeout: 20_000 });
  for (let i = 0; i < 6; i += 1) {
    const label = (await nodes.nth(i).getAttribute("aria-label")) ?? "";
    const nums = label.match(/-?\d+(?:\.\d+)?/g) ?? [];
    const z = Number.parseFloat(nums[nums.length - 1] as string);
    if (Math.abs(z - 20) < 0.5) {
      await nodes.nth(i).click();
      return;
    }
  }
  throw new Error("no top face mark");
}

function featureWrite(page: Page, partId: string) {
  return page.waitForResponse(
    (r) =>
      r.url().includes(`/parts/${partId}/features`) &&
      r.request().method() === "POST",
  );
}

test.use({ deviceScaleFactor: 2 });
// 2x frames on software GL are slow on a busy machine; the budget is for that,
// and every assertion below keeps its own limit.
test.describe.configure({ timeout: 180_000 });

test.describe("feature dialogs — Enter, defaults and placement", () => {
  test("Enter drills after a face pick; O right after reopens on the last Ø", async ({
    page,
  }) => {
    const partId = await openCubePart(page, "Enter plate");

    await page.keyboard.press("o");
    await expect(page.getByTestId("hole-editor")).toBeVisible();
    await clickTopFace(page);
    await expect(page.getByTestId("hole-face")).toContainText("20");
    await page.getByTestId("hole-diameter").fill("8");
    // Focus goes back to the viewport the way a click there leaves it: on the
    // page, not in the field. Enter must still create.
    await page.getByTestId("hole-diameter").blur();
    const write = featureWrite(page, partId);
    await page.keyboard.press("Enter");
    expect((await write).status()).toBe(201);
    await expect(
      page.getByTestId("feature-row").filter({ hasText: "Hole1" }),
    ).toBeVisible();

    // The very next keystroke is O: it must open Hole, not fall on the floor
    // while the new body evaluates. The dialog remembers Ø8.
    await page.keyboard.press("o");
    await expect(page.getByTestId("hole-editor")).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByTestId("hole-diameter")).toHaveValue("8");
    // The most local cancel first: while a pick is armed Escape disarms it,
    // and the next Escape cancels the dialog.
    const armed =
      (await page
        .getByTestId("hole-face-pick")
        .getAttribute("aria-pressed")) === "true";
    await page.keyboard.press("Escape");
    if (armed) {
      await expect(page.getByTestId("hole-face-pick")).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      await page.keyboard.press("Escape");
    }
    await expect(page.getByTestId("hole-editor")).toHaveCount(0);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 30_000,
    });
  });

  test("one Hole drills several points; Delete removes it again", async ({
    page,
  }) => {
    const partId = await openCubePart(page, "Pattern plate");

    await page.getByTestId("new-hole").click();
    await clickTopFace(page);
    await expect(page.getByTestId("hole-position")).toContainText(
      "Centre of face",
    );
    await page.getByTestId("hole-diameter").fill("3");

    // Arm Add and click the face either side of its centre mark: each click
    // on the face is another drill point. 110 px is about 5 mm at this zoom,
    // so the three Ø3 bores stay clear of each other and of the face edges.
    await page.getByTestId("hole-add-points").click();
    await expect(page.getByTestId("hole-add-points")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const centre = page.getByTestId("hole-point-center");
    await expect(centre).toBeVisible({ timeout: 20_000 });
    const box = await centre.boundingBox();
    if (box === null) throw new Error("no centre mark");
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.click(cx - 110, cy);
    await expect(page.getByTestId("hole-extra-point-0")).toBeVisible();
    await page.mouse.click(cx + 110, cy);
    await expect(page.getByTestId("hole-point-count")).toHaveText("3 holes");
    // Adding stays armed until the dialog closes.
    await expect(page.getByTestId("hole-add-points")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.screenshot({ path: `${SHOTS}/hole-three-points.png` });

    const write = featureWrite(page, partId);
    await page.keyboard.press("Enter");
    expect((await write).status()).toBe(201);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 30_000,
    });
    // Three Ø3 bores through 20 mm: 8000 - 3 × π × 1.5² × 20 ≈ 7,575.88.
    await expect(page.getByTestId("prop-volume")).toContainText("7,575.", {
      timeout: 30_000,
    });

    // Delete on the selected row removes the hole (nothing depends on it).
    const hole = page.getByTestId("feature-row").filter({ hasText: "Hole1" });
    await hole.click();
    // A double press must send ONE delete, not two.
    const deletes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "DELETE") deletes.push(request.url());
    });
    await page.keyboard.press("Delete");
    await page.keyboard.press("Delete");
    await expect(hole).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByTestId("prop-volume")).toContainText("8,000", {
      timeout: 30_000,
    });
    expect(deletes).toHaveLength(1);
  });

  test("Draft sits on the Modify band and previews the drafted body", async ({
    page,
  }) => {
    await openCubePart(page, "Draft preview");

    await expect(page.getByTestId("new-draft")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/draft-on-band.png` });
    await page.getByTestId("new-draft").click();
    await expect(page.getByTestId("draft-editor")).toBeVisible();
    await page.getByTestId("draft-angle").fill("8");

    const nodes = page.locator('[data-testid^="draft-face-"]');
    await expect(nodes).toHaveCount(6, { timeout: 20_000 });
    for (let i = 0; i < 6; i += 1) {
      const label = (await nodes.nth(i).getAttribute("aria-label")) ?? "";
      const nums = label.match(/-?\d+(?:\.\d+)?/g) ?? [];
      const z = Number.parseFloat(nums[nums.length - 1] as string);
      if (Math.abs(z - 10) < 0.5) await nodes.nth(i).dispatchEvent("click");
    }
    // The ghost moves the vertices of the four side faces above the base.
    await expect
      .poll(
        async () =>
          Number(
            (await page
              .getByTestId("viewport")
              .getAttribute("data-draft-ghost-moved")) ?? "0",
          ),
        { timeout: 20_000 },
      )
      .toBeGreaterThan(0);
    await page.screenshot({ path: `${SHOTS}/draft-preview.png` });

    // Escape cancels and the preview goes with the dialog.
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("draft-editor")).toHaveCount(0);
    await expect(page.getByTestId("viewport")).not.toHaveAttribute(
      "data-draft-ghost-moved",
      /.*/,
    );
  });

  test("Fillet keeps its seat when Pick edges is chosen", async ({ page }) => {
    await openCubePart(page, "Fillet seat");

    await page.getByTestId("new-fillet").click();
    const card = page.getByTestId("fillet-editor");
    await expect(card).toBeVisible();
    const before = await card.boundingBox();
    await page.getByTestId("fillet-mode-pick").click();
    await expect(page.getByTestId("fillet-mode-pick")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const after = await card.boundingBox();
    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
    expect(Math.abs((after?.x ?? 0) - (before?.x ?? 0))).toBeLessThan(2);
  });
});
