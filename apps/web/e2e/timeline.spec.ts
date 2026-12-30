import { expect, test, type Page } from "./fixtures";

import { createFeature, rectangleSketch, SQUARE_20 } from "./partSeed";
import {
  createPartViaApi,
  distinctCanvasColors,
  SCREENSHOT_DIR,
  seedSession,
} from "./support";
import { featureRow, rollTo, showFeature } from "./partBrowser";

/**
 * UI-W1 — the bottom TIMELINE strip, driven in a real browser against the real
 * stack (founder-directed 2026-07-30: "should the timeline be at the bottom with
 * the ability to drag the slider to revert?").
 *
 * What this proves that the component tests cannot: the travel stop can actually
 * be DRAGGED with a pointer and the drop lands on the slot under the cursor; the
 * dashed-past-the-stop encoding really renders (computed style, not a class
 * name); keyboard travel keeps focus on the stop across the move; and each move
 * genuinely rebuilds the BODY — a rolled-back build loses its fillet and then its
 * whole solid, and TO TIP brings them back.
 *
 * The founder before/after pair is captured by the `rolled-back build` test,
 * which drives ONLY `rollback-slot-1` — a hook that exists on both sides of this
 * change — so the same tree, the same state and the same frame can be shot
 * against the old tree (`SHOT_TAG=before`, sources at HEAD) and the new one.
 */

const SHOT_TAG = process.env["SHOT_TAG"] ?? "after";

/** Seed sketch → extrude → fillet(all edges, r2): a lightly rounded 20 mm cube. */
async function seedThreeOpPart(page: Page): Promise<string> {
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, "Timeline plate");
  const sketch = await createFeature(page, account.token, part.id, {
    name: "Sketch1",
    feature: { type: "sketch", version: 1, params: SQUARE_20 },
    expected_tree_version: 0,
  });
  const extrude = await createFeature(page, account.token, part.id, {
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
  await createFeature(page, account.token, part.id, {
    name: "Fillet1",
    feature: {
      type: "fillet",
      version: 1,
      params: { edges: { kind: "all_edges" }, radius_mm: 2 },
    },
    expected_tree_version: extrude.tree_version,
  });
  return part.id;
}

/** The body volume (mm³) parsed from the mass-properties readout. */
async function bodyVolume(page: Page): Promise<number> {
  const text = await page.getByTestId("prop-volume").innerText();
  const nums = text.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/g) ?? [];
  return Number.parseFloat(nums[0] ?? "NaN");
}

/** Drag the travel stop onto the way slot after feature `slotIndex`. */
async function dragStopToSlot(page: Page, slotIndex: number): Promise<void> {
  const stop = await page.getByTestId("timeline-stop").boundingBox();
  const target = await page
    .getByTestId(`rollback-slot-${slotIndex}`)
    .boundingBox();
  expect(stop).not.toBeNull();
  expect(target).not.toBeNull();
  if (stop === null || target === null) return;
  await page.mouse.move(stop.x + stop.width / 2, stop.y + stop.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    target.x + target.width / 2,
    target.y + target.height / 2,
    { steps: 12 },
  );
  await page.mouse.up();
}

/**
 * Wait for the strip's tree write to SETTLE. The stop refuses to travel while a
 * rollback is in flight (one rebuild at a time — the same mutual exclusion the
 * History tools honour), so a test that presses again too early loses the press
 * exactly as a user would.
 */
async function waitForSettled(page: Page): Promise<void> {
  await expect(page.getByTestId("timeline-strip")).not.toHaveAttribute(
    "data-busy",
    "true",
    { timeout: 30_000 },
  );
}

/** Rendered border style of a timeline chip — the solid/dashed encoding. */
async function chipBorderStyle(page: Page, index: number): Promise<string> {
  return page.evaluate((i) => {
    const chip = document.querySelector(`[data-testid="timeline-chip-${i}"]`);
    return chip === null ? "" : getComputedStyle(chip).borderTopStyle;
  }, index);
}

test.describe("timeline strip (1440×900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("reads the build order: a mark per feature, stop at the end", async ({
    page,
  }) => {
    const partId = await seedThreeOpPart(page);
    await page.goto(`/parts/${partId}`);
    await expect(page.getByTestId("timeline-strip")).toBeVisible();
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 30_000,
    });

    // The sketch is under its extrude, here as in the browser.
    await expect(page.getByTestId("timeline-chip-0")).toHaveCount(0);
    await expect(page.getByTestId("timeline-chip-1")).toContainText("Extrude1");
    await expect(page.getByTestId("timeline-chip-2")).toContainText("Fillet1");
    await expect(page.getByTestId("timeline-position")).toHaveText("2 of 2");
    await expect(page.getByTestId("timeline-stop")).toHaveAttribute(
      "aria-valuenow",
      "2",
    );
    // At the tip the escape hatch is honestly gated.
    await expect(page.getByTestId("timeline-to-tip")).toBeDisabled();
    // Every op is built, so the whole way is solid.
    expect(await chipBorderStyle(page, 2)).toBe("solid");

    await page.screenshot({
      path: `${SCREENSHOT_DIR}/timeline-tip-1440.png`,
    });
  });

  test("DRAGGING the stop back un-builds the ops past it; TO TIP restores them", async ({
    page,
  }) => {
    const partId = await seedThreeOpPart(page);
    await page.goto(`/parts/${partId}`);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 30_000,
    });
    const filleted = await bodyVolume(page);
    expect(filleted).toBeLessThan(8000);

    // Drag the stop one op back: the fillet stops being built (a full 8,000 mm³
    // cube returns) and its chip goes dashed.
    await dragStopToSlot(page, 1);
    await expect(page.getByTestId("timeline-position")).toHaveText("1 of 2", {
      timeout: 30_000,
    });
    await expect
      .poll(() => bodyVolume(page), { timeout: 30_000 })
      .toBeCloseTo(8000, 0);
    await expect(page.getByTestId("timeline-chip-2")).toHaveAttribute(
      "data-rolled-back",
      "true",
    );
    expect(await chipBorderStyle(page, 2)).toBe("dashed");
    expect(await chipBorderStyle(page, 1)).toBe("solid");
    // The tree panel still SHOWS the effect, it just no longer offers the control.
    await expect(featureRow(page, 2)).toHaveAttribute(
      "data-rolled-back",
      "true",
    );
    await expect(page.getByTestId("feature-row")).toHaveCount(3); // nothing deleted

    await page.screenshot({
      path: `${SCREENSHOT_DIR}/timeline-rolled-back-1440.png`,
    });

    // Back to the sketch, from its row's menu: no body at all, and the stop is
    // before the feature it is under.
    await waitForSettled(page);
    await rollTo(page, 0);
    await expect(page.getByTestId("timeline-position")).toHaveText("0 of 2", {
      timeout: 30_000,
    });
    await expect(page.getByTestId("body-inspector")).toBeHidden({
      timeout: 30_000,
    });

    // The escape hatch: back to everything included.
    await waitForSettled(page);
    await page.getByTestId("timeline-to-tip").click();
    await expect(page.getByTestId("timeline-position")).toHaveText("2 of 2", {
      timeout: 30_000,
    });
    await expect(page.getByTestId("body-inspector")).toBeVisible({
      timeout: 30_000,
    });
    await expect
      .poll(() => bodyVolume(page), { timeout: 30_000 })
      .toBeCloseTo(filleted, 0);
  });

  test("the stop is keyboard-operable and keeps focus across a move", async ({
    page,
  }) => {
    const partId = await seedThreeOpPart(page);
    await page.goto(`/parts/${partId}`);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 30_000,
    });

    await page.getByTestId("timeline-stop").focus();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("timeline-position")).toHaveText("1 of 2", {
      timeout: 30_000,
    });
    await waitForSettled(page);
    // Focus followed the stop, so the NEXT arrow press still travels (the
    // keyboard-first bar: one press, one op, no re-aiming).
    expect(
      await page.evaluate(
        () => document.activeElement?.getAttribute("data-testid") ?? "(none)",
      ),
    ).toBe("timeline-stop");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("timeline-position")).toHaveText("2 of 2", {
      timeout: 30_000,
    });
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 30_000,
    });
  });

  test(`founder screenshot: rolled-back build (${SHOT_TAG})`, async ({
    page,
  }) => {
    const partId = await seedThreeOpPart(page);
    await page.goto(`/parts/${partId}`);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 30_000,
    });
    // The body must be ON SCREEN before the frame, or the A/B pair compares
    // chrome over an empty grid (the shot's subject is the build, not the grid).
    await expect
      .poll(() => distinctCanvasColors(page), { timeout: 30_000 })
      .toBeGreaterThan(24);
    await page.getByTestId("rollback-slot-1").click();
    await expect(featureRow(page, 2)).toHaveAttribute(
      "data-rolled-back",
      "true",
      { timeout: 30_000 },
    );
    await expect
      .poll(() => distinctCanvasColors(page), { timeout: 30_000 })
      .toBeGreaterThan(24);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/timeline-${SHOT_TAG}-1440.png`,
    });
  });

  test("a chip selects its feature (one selection model, two surfaces)", async ({
    page,
  }) => {
    const partId = await seedThreeOpPart(page);
    await page.goto(`/parts/${partId}`);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 30_000,
    });
    await page.getByTestId("timeline-chip-1").dblclick();
    await expect(page.getByTestId("extrude-editor")).toBeVisible();
    await expect(page.getByTestId("timeline-chip-1")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

test.describe("timeline strip (1366×768)", () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test(`founder screenshot: rolled-back build at laptop width (${SHOT_TAG})`, async ({
    page,
  }) => {
    const partId = await seedThreeOpPart(page);
    await page.goto(`/parts/${partId}`);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 30_000,
    });
    // The body must be ON SCREEN before the frame, or the A/B pair compares
    // chrome over an empty grid (the shot's subject is the build, not the grid).
    await expect
      .poll(() => distinctCanvasColors(page), { timeout: 30_000 })
      .toBeGreaterThan(24);
    await page.getByTestId("rollback-slot-1").click();
    await expect(featureRow(page, 2)).toHaveAttribute(
      "data-rolled-back",
      "true",
      { timeout: 30_000 },
    );
    await expect
      .poll(() => distinctCanvasColors(page), { timeout: 30_000 })
      .toBeGreaterThan(24);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/timeline-${SHOT_TAG}-1366.png`,
    });
  });

  test("the strip stays a usable instrument at laptop width", async ({
    page,
  }) => {
    const partId = await seedThreeOpPart(page);
    await page.goto(`/parts/${partId}`);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 30_000,
    });
    await expect(page.getByTestId("timeline-chip-2")).toBeVisible();
    await expect(page.getByTestId("timeline-stop")).toBeVisible();
    await expect(page.getByTestId("timeline-to-tip")).toBeVisible();

    await page.screenshot({
      path: `${SCREENSHOT_DIR}/timeline-tip-1366.png`,
    });

    await dragStopToSlot(page, 1);
    await expect(page.getByTestId("timeline-position")).toHaveText("1 of 2", {
      timeout: 30_000,
    });
    await waitForSettled(page);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/timeline-rolled-back-1366.png`,
    });
  });
});

/** *count* square plates standing apart, each from a sketch of its own. */
async function seedPlates(page: Page, count: number): Promise<string> {
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Row of plates");
  let version = 0;
  for (let i = 0; i < count; i += 1) {
    const sketch = await createFeature(page, token, part.id, {
      name: `Outline ${i + 1}`,
      feature: {
        type: "sketch",
        version: 1,
        params: rectangleSketch(i * 12, 0, 10, 10),
      },
      expected_tree_version: version,
    });
    const plate = await createFeature(page, token, part.id, {
      name: `Plate ${i + 1}`,
      feature: {
        type: "extrude",
        version: 1,
        params: {
          profile: { kind: "feature", feature_id: sketch.feature.id },
          distance_mm: 5 + i,
          operation: "add",
          direction: "normal",
          merge: false,
        },
      },
      expected_tree_version: sketch.tree_version,
    });
    version = plate.tree_version;
  }
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 60_000,
  });
  return part.id;
}

/** The marks from left to right, by name. */
const order = (page: Page) =>
  page
    .locator('[data-testid^="timeline-chip-"]')
    .evaluateAll((marks) =>
      marks.map((mark) => mark.getAttribute("aria-label")?.split(" — ")[0]),
    );
const named = (...numbers: number[]) => numbers.map((n) => `Plate ${n}`);

test.describe("the timeline's room and order", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("a mark is dragged, moved by key and from its menu, and undone", async ({
    page,
  }) => {
    await seedPlates(page, 3);
    const strip = page.getByTestId("timeline-strip");
    await expect(strip).toHaveAttribute("data-names", "true");
    expect(await order(page)).toEqual(named(1, 2, 3));

    // By mouse: the third onto the first. That is not a click on it.
    const from = await page.getByTestId("timeline-chip-5").boundingBox();
    const to = await page.getByTestId("timeline-chip-1").boundingBox();
    if (from === null || to === null) throw new Error("no marks");
    const y = from.y + from.height / 2;
    await page.mouse.move(from.x + from.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, y, { steps: 10 });
    await expect(page.getByTestId("timeline-landing")).toBeVisible();
    await page.mouse.up();
    await expect.poll(() => order(page)).toEqual(named(3, 1, 2));
    await expect(page.locator("[data-chip][aria-pressed=true]")).toHaveCount(0);
    await waitForSettled(page);

    // By key, and the mark keeps the keyboard.
    const first = page.locator('[data-chip="0"]');
    await first.focus();
    await page.keyboard.press("Alt+ArrowRight");
    await expect.poll(() => order(page)).toEqual(named(1, 3, 2));
    await expect(page.locator('[data-chip="1"]')).toBeFocused();

    // From its menu, which is what a finger has.
    await page.locator('[data-chip="1"]').click({ button: "right" });
    await page.getByTestId("ctx-more").click();
    await expect(page.getByTestId("tree-ctx-move-down")).toContainText(
      "Move later",
    );
    await page.getByTestId("tree-ctx-move-down").click();
    await expect.poll(() => order(page)).toEqual(named(1, 2, 3));

    await page.getByTestId("undo-button").click();
    await expect.poll(() => order(page)).toEqual(named(1, 3, 2));
  });

  test("too many names become icons, and still roll back every way", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await seedPlates(page, 14);
    const strip = page.getByTestId("timeline-strip");
    const position = page.getByTestId("timeline-position");
    await expect(strip).toHaveAttribute("data-names", "false");
    await expect(page.getByTestId("timeline-chip-1")).toHaveAttribute(
      "title",
      "Plate 1",
    );
    const inView = await page.getByTestId("timeline-way").evaluate((way) => ({
      all: way.scrollWidth,
      room: way.clientWidth,
    }));
    expect(inView.all).toBeLessThanOrEqual(inView.room);

    const stop = page.getByTestId("timeline-stop");
    const middle = async (testId: string) => {
      const box = await page.getByTestId(testId).boundingBox();
      if (box === null) throw new Error(`${testId} is not drawn`);
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    // By mouse: to the gap after the sixth.
    const grip = await middle("timeline-stop");
    const sixth = await middle("timeline-chip-11");
    await page.mouse.move(grip.x, grip.y);
    await page.mouse.down();
    await page.mouse.move(sixth.x + 18, sixth.y, { steps: 12 });
    await page.mouse.up();
    await expect(position).toHaveText("6 of 14");
    await waitForSettled(page);
    await expect(strip).toHaveAttribute("data-names", "false");
    await stop.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(position).toHaveText("5 of 14");
    await waitForSettled(page);
    await page.getByTestId("timeline-chip-19").click({ button: "right" });
    await page.getByTestId("tree-ctx-roll-back").click();
    await expect(position).toHaveText("10 of 14");
    await waitForSettled(page);

    // A wide window has room for the names again.
    await page.setViewportSize({ width: 2560, height: 1000 });
    await expect(strip).toHaveAttribute("data-names", "true");
  });

  test("hidden in Settings, a part still rolls back and forward from its tree", async ({
    page,
  }) => {
    const partId = await seedThreeOpPart(page);
    await page.goto("/settings");
    await page.getByTestId("settings-timeline-hidden").click();
    await page.goto(`/parts/${partId}`);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 60_000,
    });
    await expect(page.getByTestId("timeline-strip")).toHaveCount(0);
    await rollTo(page, 1);
    await expect(featureRow(page, 2)).toHaveAttribute(
      "data-rolled-back",
      "true",
      { timeout: 30_000 },
    );
    await expect(page.getByTestId("body-status")).toHaveText("Rolled back");
    await (await showFeature(page, 1)).click({ button: "right" });
    await page.getByTestId("tree-ctx-roll-to-end").click();
    await expect(page.getByTestId("body-status")).toHaveText("Up to date", {
      timeout: 30_000,
    });
  });
});

test.describe("the timeline by finger", () => {
  test.use({ hasTouch: true, viewport: { width: 1280, height: 800 } });

  test("the stop is dragged, and a gap is tapped", async ({ page }) => {
    const partId = await seedThreeOpPart(page);
    await page.goto(`/parts/${partId}`);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 60_000,
    });
    const box = async (testId: string) => {
      const at = await page.getByTestId(testId).boundingBox();
      if (at === null) throw new Error(`${testId} is not drawn`);
      return { x: at.x + at.width / 2, y: at.y + at.height / 2 };
    };
    const from = await box("timeline-stop");
    const to = await box("rollback-slot-1");
    const session = await page.context().newCDPSession(page);
    const touch = (
      type: "touchStart" | "touchMove" | "touchEnd",
      ...touchPoints: { x: number; y: number }[]
    ) => session.send("Input.dispatchTouchEvent", { type, touchPoints });
    await touch("touchStart", from);
    for (let i = 1; i <= 6; i += 1) {
      await touch("touchMove", {
        x: from.x + ((to.x - from.x) * i) / 6,
        y: from.y,
      });
    }
    await touch("touchEnd");
    const position = page.getByTestId("timeline-position");
    await expect(position).toHaveText("1 of 2", { timeout: 30_000 });
    await waitForSettled(page);
    await page.getByTestId("rollback-slot-2").tap();
    await expect(position).toHaveText("2 of 2", { timeout: 30_000 });
  });
});
