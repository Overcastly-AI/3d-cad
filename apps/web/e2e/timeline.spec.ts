import { expect, test, type Page } from "./fixtures";

import { createFeature, rectangleSketch, SQUARE_20 } from "./partSeed";
import { createPartViaApi, SCREENSHOT_DIR, seedSession } from "./support";
import { featureRow, rollTo, showFeature } from "./partBrowser";

/**
 * UI-W1 — the bottom TIMELINE strip, driven in a real browser against the real
 * stack (founder-directed 2026-07-30: "should the timeline be at the bottom with
 * the ability to drag the slider to revert?").
 *
 * What this proves that the component tests cannot: the travel stop can actually
 * be DRAGGED with a pointer and the drop lands after the step under it; a long
 * build scrolls with the stop and the selected step in view; keyboard travel
 * keeps focus on the stop across the move; and each move
 * genuinely rebuilds the BODY — a rolled-back build loses its fillet and then its
 * whole solid, and TO TIP brings them back.
 */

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

/** Where the middle of the stop has to be to stand after a mark before it. */
async function afterMark(page: Page, index: number) {
  const stop = await page.getByTestId("timeline-stop").boundingBox();
  const mark = await page.getByTestId(`timeline-chip-${index}`).boundingBox();
  if (stop === null || mark === null) throw new Error("not drawn");
  return {
    from: { x: stop.x + stop.width / 2, y: stop.y + stop.height / 2 },
    to: mark.x + mark.width + stop.width / 2,
  };
}

/** Drag the travel stop back to just after feature *index*. */
async function dragStopAfter(page: Page, index: number): Promise<void> {
  const { from, to } = await afterMark(page, index);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to, from.y, { steps: 12 });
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

/** Is the mark drawn on the hatching of what is held back? */
const hatched = (page: Page, index: number) =>
  page
    .getByTestId(`timeline-chip-${index}`)
    .evaluate((chip) => getComputedStyle(chip).backgroundImage !== "none");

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
    await expect(page.getByTestId("timeline-chip-1")).toHaveAccessibleName(
      /^Extrude1 — extrude, adds material/,
    );
    await expect(page.getByTestId("timeline-chip-2")).toHaveAccessibleName(
      /^Fillet1 — /,
    );
    await expect(page.getByTestId("timeline-position")).toHaveText("2 steps");
    await expect(page.getByTestId("timeline-stop")).toHaveAttribute(
      "aria-valuenow",
      "2",
    );
    // At the tip the escape hatch is honestly gated.
    await expect(page.getByTestId("timeline-to-tip")).toBeDisabled();
    // Every step is built, so none is hatched.
    expect(await hatched(page, 2)).toBe(false);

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
    // cube returns) and its mark is hatched.
    await dragStopAfter(page, 1);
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
    expect(await hatched(page, 2)).toBe(true);
    expect(await hatched(page, 1)).toBe(false);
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
    await expect(page.getByTestId("timeline-position")).toHaveText("2 steps", {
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
    await expect(page.getByTestId("timeline-position")).toHaveText("2 steps", {
      timeout: 30_000,
    });
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 30_000,
    });
  });

  test("the step buttons and [ ] roll the build from anywhere in the part", async ({
    page,
  }) => {
    const partId = await seedThreeOpPart(page);
    await page.goto(`/parts/${partId}`);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 30_000,
    });
    const position = page.getByTestId("timeline-position");
    await page.keyboard.press("[");
    await expect(position).toHaveText("1 of 2", { timeout: 30_000 });
    await waitForSettled(page);
    await expect(page.getByTestId("timeline-back")).toBeDisabled();
    await page.getByTestId("timeline-forward").click();
    await expect(position).toHaveText("2 steps", { timeout: 30_000 });
    await waitForSettled(page);
    await page.keyboard.press("Shift+[");
    await expect(position).toHaveText("1 of 2", { timeout: 30_000 });
    await waitForSettled(page);

    // In a command the keys are the command's.
    await page.keyboard.press("Shift+]");
    await expect(position).toHaveText("2 steps", { timeout: 30_000 });
    await waitForSettled(page);
    await page.getByTestId("timeline-chip-1").dblclick();
    await expect(page.getByTestId("extrude-editor")).toBeVisible();
    await page.getByTestId("timeline-strip").hover();
    await page.keyboard.press("[");
    await expect(page.getByTestId("timeline-stop")).toHaveAttribute(
      "aria-valuemax",
      "2",
    );
    await page.keyboard.press("Escape");
    await expect(position).toHaveText("2 steps");
  });

  test("resting on a step says what it is, over the view and its panels", async ({
    page,
  }) => {
    const partId = await seedThreeOpPart(page);
    await page.goto(`/parts/${partId}`);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 30_000,
    });
    const card = page.getByTestId("timeline-card");
    await page.getByTestId("timeline-chip-1").hover();
    await expect(card).toContainText("Extrude 20 mm, add");
    // It has no pointer of its own, so ask the page what is painted there.
    const onTop = await card.evaluate((element) => {
      (element as HTMLElement).style.pointerEvents = "auto";
      const box = element.getBoundingClientRect();
      const at = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + 4,
      );
      return element.contains(at);
    });
    expect(onTop).toBe(true);
    await page.mouse.move(700, 300);
    await expect(card).toHaveCount(0);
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

    await dragStopAfter(page, 1);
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
    await expect(strip).toBeVisible();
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
    await expect(page.getByTestId("timeline-landing-note")).toHaveText(
      "Plate 3, to the start",
    );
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

  test("a part of 60 steps scrolls, with the stop and the selected step in view", async ({
    page,
  }) => {
    test.setTimeout(600_000);
    await seedPlates(page, 60);
    const way = page.getByTestId("timeline-way");
    const stop = page.getByTestId("timeline-stop");
    const position = page.getByTestId("timeline-position");
    const scroll = () => way.evaluate((element) => element.scrollLeft);
    /** Wholly inside the way, and nothing painted over its middle. */
    const inView = (testId: string) =>
      page.getByTestId(testId).evaluate((element) => {
        const box = element.getBoundingClientRect();
        const room = document
          .querySelector('[data-testid="timeline-way"]')!
          .getBoundingClientRect();
        const at = document.elementFromPoint(
          box.left + box.width / 2,
          box.top + box.height / 2,
        );
        return (
          box.left >= room.left - 1 &&
          box.right <= room.right + 1 &&
          element.contains(at)
        );
      });
    await expect(position).toHaveText("60 steps");
    expect(
      await way.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      ),
    ).toBeGreaterThan(200);
    // It opens at the end, where the work is.
    await expect.poll(scroll).toBeGreaterThan(200);
    expect(await inView("timeline-chip-119")).toBe(true);

    // The wheel runs along it, and the stop stays on its edge.
    await way.hover();
    await page.mouse.wheel(0, -5000);
    await expect.poll(scroll).toBe(0);
    expect(await inView("timeline-stop")).toBe(true);
    await expect(page.getByTestId("timeline-more-right")).toBeAttached();
    await expect(page.getByTestId("timeline-more-left")).toHaveCount(0);

    // A step picked in the browser comes into view, clear of the stop.
    for (const index of [119, 1, 61]) {
      await (await showFeature(page, index)).click();
      await expect.poll(() => inView(`timeline-chip-${index}`)).toBe(true);
      expect(await inView("timeline-stop")).toBe(true);
    }

    // Roll far back: the stop takes the strip with it.
    await stop.focus();
    await page.keyboard.press("Home");
    await expect(position).toHaveText("1 of 60");
    await waitForSettled(page);
    await expect.poll(scroll).toBe(0);
    await (await showFeature(page, 119)).click();
    await expect.poll(() => inView("timeline-chip-119")).toBe(true);
    expect(await inView("timeline-stop")).toBe(true);

    // Dragged to the edge, it scrolls on: from the first step to past the 40th.
    await expect.poll(scroll).toBeGreaterThan(200);
    const grip = (await stop.boundingBox())!;
    const room = (await way.boundingBox())!;
    const y = grip.y + grip.height / 2;
    await page.mouse.move(grip.x + grip.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(room.x + room.width - 120, y, { steps: 12 });
    await page.mouse.up();
    await expect(position).toHaveText(/^(4|5)\d of 60$/);
    await waitForSettled(page);

    // From a mark's own menu.
    await page.getByTestId("timeline-chip-99").click({ button: "right" });
    await page.getByTestId("tree-ctx-roll-back").click();
    await expect(position).toHaveText("50 of 60");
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

  test("the stop is dragged, a tap edits, and a held step rolls forward", async ({
    page,
  }) => {
    const partId = await seedThreeOpPart(page);
    await page.goto(`/parts/${partId}`);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 60_000,
    });
    // 44 px for a finger, where the screen is one.
    const coarse = await page.evaluate(
      () => matchMedia("(pointer: coarse)").matches,
    );
    const strip = (await page.getByTestId("timeline-strip").boundingBox())!;
    expect(strip.height).toBe(coarse ? 44 : 32);

    const { from, to } = await afterMark(page, 1);
    const session = await page.context().newCDPSession(page);
    const touch = (
      type: "touchStart" | "touchMove" | "touchEnd",
      ...touchPoints: { x: number; y: number }[]
    ) => session.send("Input.dispatchTouchEvent", { type, touchPoints });
    await touch("touchStart", from);
    for (let i = 1; i <= 6; i += 1) {
      await touch("touchMove", {
        x: from.x + ((to - from.x) * i) / 6,
        y: from.y,
      });
    }
    await touch("touchEnd");
    const position = page.getByTestId("timeline-position");
    await expect(position).toHaveText("1 of 2", { timeout: 30_000 });
    await waitForSettled(page);

    // A tap edits, as on the feature's row in the browser.
    const mark = page.getByTestId("timeline-chip-2");
    await page.getByTestId("timeline-chip-1").tap();
    await expect(page.getByTestId("extrude-editor")).toBeVisible();
    await page.getByTestId("in-command-cancel").tap();
    await expect(page.getByTestId("extrude-editor")).toHaveCount(0);

    // Held for half a second, its menu.
    const box = (await mark.boundingBox())!;
    await touch("touchStart", {
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
    });
    await page.waitForTimeout(700);
    await touch("touchEnd");
    await page.getByTestId("tree-ctx-roll-back").tap();
    await expect(position).toHaveText("2 steps", { timeout: 30_000 });
  });
});
