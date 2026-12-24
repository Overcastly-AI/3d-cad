/**
 * A FEATURE PATTERN PREVIEWS ITS FEATURES (benchmark 2026-12b, PATTERN-GHOST):
 * a hole's pattern shows holes, a boss's pattern shows bosses, each in its own
 * tint, never copies of the whole plate. And Mirror opens on the plane just
 * made, or on the selected one (defect 12).
 */
import { mkdirSync } from "node:fs";

import { expect, test, type Page } from "./fixtures";
import { installSceneProbe, waitForCameraStill } from "./invariants";
import { createFeature } from "./partSeed";
import { circles, rectangle, sketchFeature, solidViaApi } from "./patternFlow";
import { seedSession, waitForFrames } from "./support";

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
test.describe.configure({ timeout: 180_000 });

/** Set to `before` or `after` to write the founder's pictures. */
const SHOTS = process.env["GHOST_SHOTS"] ?? "";
async function shoot(page: Page, name: string): Promise<void> {
  if (SHOTS === "") return;
  const dir = "../../docs/screenshots/pattern-ghost";
  mkdirSync(dir, { recursive: true });
  await waitForFrames(page, 3);
  await page.screenshot({ path: `${dir}/${SHOTS}-${name}.png` });
}

/** A 90 x 40 x 10 plate with a boss (chip 3) and a cut hole (chip 5). */
async function openPlate(page: Page): Promise<string> {
  await installSceneProbe(page);
  const { token } = await seedSession(page);
  const partId = await solidViaApi(page, token, "Ghost plate", [
    { entities: rectangle(0, 0, 90, 40), depth: 10 },
    { entities: circles(4, [{ x: 12, y: 30 }]), depth: 18 },
  ]);
  const sketch = await createFeature(page, token, partId, {
    name: "Sketch3",
    feature: sketchFeature(circles(4, [{ x: 12, y: 12 }])),
    expected_tree_version: 4,
  });
  await createFeature(page, token, partId, {
    name: "Cut1",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketch.feature.id },
        distance_mm: 10,
        operation: "cut",
        direction: "normal",
      },
    },
    expected_tree_version: sketch.tree_version,
  });
  await page.goto(`/parts/${partId}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 45_000,
  });
  await page.keyboard.press("Home");
  await waitForCameraStill(page);
  return partId;
}

async function patternOf(page: Page, chip: number): Promise<void> {
  await page.getByTestId(`timeline-chip-${chip}`).click();
  await page.keyboard.press("p");
  await expect(page.getByTestId("pattern-editor")).toBeVisible();
  await page.getByTestId("pattern-spacing").fill("22");
  await waitForCameraStill(page);
}

test("a hole's pattern ghosts holes and a boss's ghosts bosses, row and ring", async ({
  page,
}) => {
  await openPlate(page);
  const viewport = page.getByTestId("viewport");

  await patternOf(page, 5);
  await shoot(page, "hole");
  await expect(viewport).toHaveAttribute("data-feature-ghost-kinds", "removed");
  await expect(viewport).toHaveAttribute("data-feature-ghost-copies", "2");
  // The plate itself is not repeated.
  await expect(viewport).not.toHaveAttribute(
    "data-pattern-ghost-segments",
    /./,
  );
  await page.getByTestId("pattern-count").fill("4");
  await expect(viewport).toHaveAttribute("data-feature-ghost-copies", "3");

  // A ring turns the same feature, which an outline could not show.
  await page.getByTestId("pattern-kind-circular").click();
  await expect(viewport).toHaveAttribute("data-feature-ghost-kinds", "removed");

  // The whole body still previews as the body.
  await page.getByTestId("pattern-kind-linear").click();
  await page.getByTestId("pattern-scope-body").click();
  await expect(viewport).toHaveAttribute("data-pattern-ghost-segments", /\d+/);
  await expect(viewport).not.toHaveAttribute("data-feature-ghost-kinds", /./);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pattern-editor")).toHaveCount(0);

  await patternOf(page, 3);
  await expect(viewport).toHaveAttribute("data-feature-ghost-kinds", "added");
  await shoot(page, "boss");
  await page.keyboard.press("Enter");
  await expect(
    page.getByTestId("feature-row").filter({ hasText: "Pattern1" }),
  ).toBeVisible({ timeout: 30_000 });
});

test("Mirror opens on the plane just made, and on a selected plane", async ({
  page,
}) => {
  await openPlate(page);
  // Nothing made yet: XY, as before.
  await page.keyboard.press("i");
  await expect(page.getByTestId("mirror-plane-XY")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("Escape");

  for (const name of ["Plane1", "Plane2"]) {
    await page.keyboard.press("/");
    await page.keyboard.type("datum");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("datum-editor")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(
      page.getByTestId("feature-row").filter({ hasText: name }),
    ).toBeVisible({ timeout: 30_000 });
  }
  const chosen = page.locator('[data-testid^="mirror-plane-"]', {
    hasText: /Plane/,
  });
  await page.keyboard.press("i");
  await expect(chosen.filter({ hasText: "Plane2" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("Escape");

  await page.locator('[data-testid^="timeline-chip-"]').nth(-2).click();
  await page.keyboard.press("i");
  await expect(chosen.filter({ hasText: "Plane1" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
