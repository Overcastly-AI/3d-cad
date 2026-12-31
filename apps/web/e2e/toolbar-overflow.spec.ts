import { buildTool, turnOnAddons } from "./addons";
import { expect, test, type Page } from "./fixtures";

import { createFeature, seedCube, SQUARE_20 } from "./partSeed";
import {
  SCREENSHOT_DIR,
  createPartViaApi,
  distinctCanvasColors,
  seedSession,
} from "./support";

/**
 * Command-band overflow + tooltip-stacking regression guard (the 2026-07-24
 * hard-audit P0 + P1, docs/UI-REVIEW.md "HARD AUDIT").
 *
 * The defect class: `ToolButton`'s label tier was viewport-breakpoint
 * arithmetic ("labeled band ≈ 1315px → fits ≥1360") written before the
 * Sheet-metal + Inspect groups landed — at 1440–1600 the labeled band
 * overflowed the frame, whole tool groups rendered off-screen, and hovering
 * a hidden tool horizontally scrolled the ENTIRE app. The fix is measured:
 * `CommandBand` probes whether the labeled row fits its own width and steps
 * tiers, and clips its own X overflow so the band can never widen the root.
 *
 * These specs pin the invariants at the audit's exact widths so a future
 * tool group can never silently re-introduce the clip:
 *   1. every tool group (History … Inspect) fully inside the frame;
 *   2. document scrollWidth == clientWidth (no app-level horizontal scroll);
 *   3. hovering/focusing the LAST tool never scrolls the app;
 *   4. the band's chosen tier actually FITS (content <= bandWidth) — the
 *      width-independent form of "never silently clip", valid for any
 *      future group set. If even the icon tier ever fails this at 1280,
 *      move quieter verbs into a group's ▾ menu (`ToolGroup.more`) — do not widen a magic number;
 *   5. a CREATE-group tooltip paints ABOVE the feature-tree panel (the P1:
 *      the band's old `z-10` context trapped tooltips under `z-30` panels).
 *
 * Since EXPORT-1 the tier is GRADUATED rather than all-or-nothing: the band
 * sheds labels one `ToolGroup.labelPriority` level at a time. Six groups made
 * the old two-position switch untenable — the fully labeled row needs 2650.9px
 * against 1047.5px of icons, so no display in the 1280–2560 range could show a
 * single label. These specs now pin the ORDER as well as the fit, because the
 * order is the design decision: sheet metal sheds first. Export has its own
 * button in the header, so the row it used to hold belongs to the tools.
 */

/** Every group eyebrow on the part command band, left to right. */
const BAND_GROUPS = [
  "History",
  "Create",
  "Modify",
  "Sheet metal",
  "Build",
  "Inspect",
] as const;

async function openEmptyPart(page: Page): Promise<void> {
  const account = await seedSession(page);
  await turnOnAddons(
    page,
    account.token,
    "cabinets",
    "construction",
    "twisted_prism",
  );
  const part = await createPartViaApi(page, account.token, "Band part");
  await page.goto(`/parts/${part.id}`);
  // The tree has loaded once Sketch arms — the band is in its resting state.
  await expect(page.getByTestId("new-sketch")).toBeEnabled();
}

/**
 * The band's measured-tier truth, read straight off the primitive.
 *
 * `contentWidth` — not the row's rect — is the honest fit probe. The row is
 * `w-max min-w-full`, so once the tools are narrower than the frame its rect
 * width is pinned to the band's and `rowWidth <= bandWidth` becomes a
 * tautology that cannot fail. What actually answers "does the band clip" is
 * how far the RIGHTMOST group reaches from the band's left edge.
 */
async function bandFit(page: Page) {
  return page.getByTestId("top-toolbar").evaluate((band) => {
    const left = band.getBoundingClientRect().left;
    const groups = Array.from(
      band.querySelectorAll<HTMLElement>("[role=group], [data-label-priority]"),
    );
    return {
      tier: band.getAttribute("data-band-tier"),
      bandWidth: band.clientWidth,
      contentWidth: Math.max(
        0,
        ...groups.map((g) => g.getBoundingClientRect().right - left),
      ),
      /** Which groups, and tools on their own account, kept their words. */
      labeled: groups
        .filter(
          (g) =>
            g.dataset.labelPriority !== undefined && g.dataset.labels !== "off",
        )
        .map((g) => g.getAttribute("aria-label")),
    };
  });
}

async function appScroll(page: Page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    scrollLeft: document.documentElement.scrollLeft,
    scrollX: window.scrollX,
  }));
}

// At all three widths the band keeps some groups' words and shows the rest as
// icons. A new low-frequency verb goes into its group's ▾ menu
// (`ToolGroup.more`), not onto the row.
for (const { width, height, tier } of [
  { width: 1280, height: 800, tier: "mixed" },
  { width: 1440, height: 900, tier: "mixed" },
  { width: 1600, height: 900, tier: "mixed" },
] as const) {
  test.describe(`command band at ${width}×${height}`, () => {
    test.use({ viewport: { width, height } });

    test("every tool group is inside the frame and nothing scrolls the app", async ({
      page,
    }) => {
      await openEmptyPart(page);

      // 1. Every group — including the audit's hidden SHEET METAL + INSPECT —
      //    renders fully inside the frame.
      for (const name of BAND_GROUPS) {
        const group = page.getByRole("group", { name, exact: true });
        await expect(group).toBeVisible();
        const box = await group.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      }
      // The very last tool (Measure) — the one whose hover used to scroll the
      // whole app into the void — sits fully inside the frame.
      const measure = await page.getByTestId("measure-tool").boundingBox();
      expect(measure).not.toBeNull();
      expect(measure!.x + measure!.width).toBeLessThanOrEqual(width);

      // 2. No app-level horizontal scroll exists at all.
      const before = await appScroll(page);
      expect(before.scrollWidth).toBe(before.clientWidth);

      // 3. Hovering AND focusing the last tool scrolls nothing (the band
      //    clips its own overflow; `clip` forbids even programmatic scroll).
      await page.getByTestId("measure-tool").hover();
      await page.getByTestId("measure-tool").focus();
      const after = await appScroll(page);
      expect(after.scrollLeft).toBe(0);
      expect(after.scrollX).toBe(0);
      expect(after.scrollWidth).toBe(after.clientWidth);
      // The band itself did not scroll either — Measure is where it was.
      const measureAfter = await page.getByTestId("measure-tool").boundingBox();
      expect(measureAfter!.x).toBeCloseTo(measure!.x, 0);

      // 4. The measured tier actually fits — the width-independent guard that
      //    stays valid whatever groups land later.
      const fit = await bandFit(page);
      expect(fit.contentWidth).toBeLessThanOrEqual(fit.bandWidth + 1);
      expect(fit.tier).toBe(tier);

      // 5. The SHEDDING ORDER is the design decision, so it is asserted, not
      //    left to arithmetic: the families go to icons first, and Sketch,
      //    where a part begins, keeps its word to the last.
      expect(fit.labeled).not.toContain("Sheet metal");
      expect(fit.labeled.join()).toContain("New sketch");
    });
  });
}

/** Is the button's own inline label — not its tooltip — really painted? */
async function inlineLabelShown(
  page: Page,
  testId: string,
  text: string,
): Promise<boolean> {
  return page
    .getByTestId(testId)
    .evaluate(
      (btn, want) =>
        Array.from(btn.querySelectorAll(":scope > span")).some(
          (span) =>
            !span.hasAttribute("aria-hidden") &&
            span.textContent === want &&
            getComputedStyle(span).display !== "none",
        ),
      text,
    );
}

test.describe("the band buys labels back as it widens (2000)", () => {
  test.use({ viewport: { width: 2000, height: 1000 } });

  test("CREATE gets its words back — measured, not hardcoded", async ({
    page,
  }) => {
    await openEmptyPart(page);

    // At 2000 Create has its words back, and Modify and Sheet metal (the widest
    // labels, for a family inert on most parts) are still icons.
    await expect(page.getByTestId("top-toolbar")).toHaveAttribute(
      "data-band-tier",
      "mixed",
    );
    expect(await inlineLabelShown(page, "new-extrude", "Extrude")).toBe(true);
    // Fillet is one of the few that keep their word on their own account.
    expect(await inlineLabelShown(page, "new-fillet", "Fillet")).toBe(true);
    expect(await inlineLabelShown(page, "new-base-flange", "Base flange")).toBe(
      false,
    );

    const fit = await bandFit(page);
    expect(fit.contentWidth).toBeLessThanOrEqual(fit.bandWidth + 1);
    expect(fit.labeled).not.toContain("Sheet metal");
  });
});

test.describe("the fully labeled tier returns when it genuinely fits (3000)", () => {
  test.use({ viewport: { width: 3000, height: 1000 } });

  test("every group has its words, and the row still fits", async ({
    page,
  }) => {
    await openEmptyPart(page);

    // The top of the ramp: the guard that the probe really is measuring and not
    // latched to a tier.
    await expect(page.getByTestId("top-toolbar")).toHaveAttribute(
      "data-band-tier",
      "labeled",
    );
    expect(await inlineLabelShown(page, "new-base-flange", "Base flange")).toBe(
      true,
    );
    const fit = await bandFit(page);
    expect(fit.contentWidth).toBeLessThanOrEqual(fit.bandWidth + 1);
    for (const name of BAND_GROUPS.filter((one) => one !== "History"))
      expect(fit.labeled).toContain(name);
  });
});

test.describe("nothing is unreachable at the 1280 floor", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("Pipe, Plane along path and Twisted prism are one click (or key) away", async ({
    page,
  }) => {
    // A sketch, so the path-consuming verbs are live rather than explained.
    const account = await seedSession(page);
    await turnOnAddons(
      page,
      account.token,
      "cabinets",
      "construction",
      "twisted_prism",
    );
    const part = await createPartViaApi(page, account.token, "Reach part");
    await createFeature(page, account.token, part.id, {
      name: "Sketch1",
      feature: { type: "sketch", version: 1, params: SQUARE_20 },
      expected_tree_version: 0,
    });
    await page.goto(`/parts/${part.id}`);
    await expect(page.getByTestId("new-sketch")).toBeEnabled();

    /** The element's whole box is inside the 1280 frame. */
    const inFrame = async (testId: string) => {
      const box = await page.getByTestId(testId).boundingBox();
      expect(box, `${testId} is not rendered`).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(1280);
    };

    // Wall, Deck and Twisted prism (PLUGIN-UI) are at most one click away.
    for (const id of ["loft.wall", "loft.deck"]) {
      const box = await (await buildTool(page, id)).boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(1280);
      await page.keyboard.press("Escape");
    }
    if (!(await page.getByTestId("plugin-tool-loft.twisted_prism").isVisible()))
      await page.getByTestId("build-more").click();
    const prism = page.getByTestId("plugin-tool-loft.twisted_prism");
    await expect(prism).toBeEnabled();
    await expect(prism).toHaveAccessibleName(/^Twisted prism/);
    await inFrame("plugin-tool-loft.twisted_prism");
    // Timber frame (TIMBER-FRAME) is there too, inside the frame.
    const timber = page.getByTestId("plugin-tool-loft.timber_frame");
    await expect(timber).toBeEnabled();
    await inFrame("plugin-tool-loft.timber_frame");
    await page.keyboard.press("Escape");
    await expect(prism).toBeHidden();

    // CREATE ▾ names itself on hover, like every band control.
    const more = page.getByTestId("create-more");
    await expect(more).toHaveAccessibleName("More Create tools");
    await more.hover();
    await expect(more.locator("[data-tooltip]")).toHaveText(
      "More Create tools",
    );

    // Pointer: CREATE ▾ → Pipe opens the pipe editor.
    await more.click();
    await expect(page.getByTestId("new-pipe")).toBeEnabled();
    await inFrame("new-pipe");
    await inFrame("tool-plane-along-path");
    await page.getByTestId("new-pipe").click();
    await expect(page.getByTestId("pipe-editor")).toBeVisible();
    await page.getByTestId("pipe-cancel").click();
    await expect(page.getByTestId("pipe-editor")).toBeHidden();

    // Keyboard: focus the trigger, Enter opens the group's tools by name with
    // the ones that are only here after them. End takes the last, Drawing, and
    // Up from it Plane along path; Enter opens the datum editor on that kind.
    await more.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem").first()).toBeFocused();
    await page.keyboard.press("End");
    await expect(page.getByTestId("part-drawing")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(page.getByTestId("tool-plane-along-path")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("datum-editor")).toBeVisible();
    await expect(page.getByTestId("datum-kind")).toHaveValue("along_path");
    await page.getByTestId("datum-cancel").click();

    // MODIFY ▾ holds Combine; on a one-sketch part it cannot act, and it
    // says what it needs instead of going quiet.
    await page.getByTestId("modify-more").click();
    await expect(page.getByTestId("new-combine")).toHaveAccessibleName(
      /needs two bodies$/,
    );
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("modify-more")).toBeFocused();
  });
});

for (const width of [1280, 1920] as const) {
  test.describe(`band shot at ${width}`, () => {
    test.use({ viewport: { width, height: 900 } });

    test(`the part band at ${width}`, async ({ page }) => {
      await openEmptyPart(page);
      const fit = await bandFit(page);
      expect(fit.contentWidth).toBeLessThanOrEqual(fit.bandWidth + 1);
      // `page.screenshot` with a clip, not `locator.screenshot`: only the
      // former goes through the UPDATE_SCREENSHOTS write gate (fixtures.ts).
      const band = await page.getByTestId("top-toolbar").boundingBox();
      await page.screenshot({
        path: `${SCREENSHOT_DIR}/toolbar-${width}.png`,
        clip: band!,
      });
    });
  });
}

test.describe("band tooltips paint above the floating panels (audit P1)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a CREATE-group gate-reason tooltip is not occluded by the feature tree", async ({
    page,
  }) => {
    await openEmptyPart(page);

    // A disabled tool over the tree: its reason hangs from the row straight
    // over the feature-tree panel.
    const extrude = page.getByTestId("undo-button");
    await expect(extrude).toBeDisabled();
    await extrude.hover();
    const tooltip = extrude.locator("[data-tooltip]");
    await expect
      .poll(() =>
        tooltip.evaluate((el) => Number(getComputedStyle(el).opacity)),
      )
      .toBeGreaterThan(0.5);

    // Precondition: the tooltip really overlaps the tree panel's rect —
    // otherwise the z-order assert below would be vacuous.
    const panel = await page
      .getByTestId("panel-collapse-tree")
      .evaluate((el) => {
        const r = el.parentElement!.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      });
    const tip = await tooltip.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });
    expect(tip.left).toBeLessThan(panel.right);
    expect(tip.right).toBeGreaterThan(panel.left);
    expect(tip.bottom).toBeGreaterThan(panel.top);

    // The z-order truth: the topmost paint at the tooltip's center is the
    // tooltip itself, not the panel. (The tooltip is pointer-events:none by
    // design; it is made hit-testable only for the duration of the probe.)
    const paintsOnTop = await tooltip.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const style = (el as HTMLElement).style;
      style.pointerEvents = "auto";
      const hit = document.elementFromPoint(
        r.left + r.width / 2,
        r.top + r.height / 2,
      );
      style.pointerEvents = "";
      return el === hit || el.contains(hit);
    });
    expect(paintsOnTop).toBe(true);

    await page.screenshot({
      path: `${SCREENSHOT_DIR}/toolbar-tooltip-above-panel-1440.png`,
    });
  });
});

/**
 * Founder before/after gallery (gated by UPDATE_SCREENSHOTS, e2e/fixtures.ts).
 * Befores are the audit's own evidence: `docs/screenshots/audit-ui/
 * 19-bracket-measure-armed-1440.png` (half-frame void after a hover-scroll)
 * and `29-band-1600.png` (SHEET METAL clipped, INSPECT gone).
 */
const BAND_RECTANGLE = {
  plane: { kind: "datum_plane", plane: "XY" },
  entities: [
    { id: "e1", kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
    { id: "e2", kind: "line", start: { x: 10, y: 0 }, end: { x: 10, y: 20 } },
    { id: "e3", kind: "line", start: { x: 10, y: 20 }, end: { x: 0, y: 20 } },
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
    { kind: "distance", entity: "e1", value_mm: 10 },
    { kind: "distance", entity: "e2", value_mm: 20 },
    { kind: "fixed", point: { entity: "e1", point: "start" } },
  ],
};

/** Seed a part with a solid body so the whole band is armed for the shot. */
async function seedBodiedPart(page: Page): Promise<{ id: string }> {
  const account = await seedSession(page);
  await turnOnAddons(
    page,
    account.token,
    "cabinets",
    "construction",
    "twisted_prism",
  );
  const part = await createPartViaApi(page, account.token, "Band body");
  const sketch = await page.request.post(`/api/v1/parts/${part.id}/features`, {
    data: {
      name: "Sketch1",
      feature: { type: "sketch", version: 1, params: BAND_RECTANGLE },
      expected_tree_version: 0,
    },
    headers: { Authorization: `Bearer ${account.token}` },
  });
  if (!sketch.ok()) {
    throw new Error(`e2e seed sketch failed: ${sketch.status()}`);
  }
  const created = (await sketch.json()) as {
    feature: { id: string };
    tree_version: number;
  };
  const extrude = await page.request.post(`/api/v1/parts/${part.id}/features`, {
    data: {
      name: "Extrude1",
      feature: {
        type: "extrude",
        version: 1,
        params: {
          profile: { kind: "feature", feature_id: created.feature.id },
          distance_mm: 30,
          operation: "add",
          direction: "normal",
        },
      },
      expected_tree_version: created.tree_version,
    },
    headers: { Authorization: `Bearer ${account.token}` },
  });
  if (!extrude.ok()) {
    throw new Error(`e2e seed extrude failed: ${extrude.status()}`);
  }
  return part;
}

for (const [width, height] of [
  [1440, 900],
  [1600, 900],
] as const) {
  test.describe(`founder shot — full band at ${width}`, () => {
    test.use({ viewport: { width, height } });

    test(`every group aboard with a body at ${width}`, async ({ page }) => {
      const part = await seedBodiedPart(page);
      await page.goto(`/parts/${part.id}`);
      await expect(page.getByTestId("prop-volume")).toContainText("6,000", {
        timeout: 30_000,
      });
      await expect
        .poll(() => distinctCanvasColors(page), { timeout: 20_000 })
        .toBeGreaterThan(24);
      await expect(
        page.getByRole("group", { name: "Inspect", exact: true }),
      ).toBeVisible();
      await page.screenshot({
        path: `${SCREENSHOT_DIR}/toolbar-band-fix-${width}.png`,
      });
    });
  });
}

test.describe("INSPECT ▾ holds Section view, and says when it is on (1280)", () => {
  test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

  test("Section view toggles from the Inspect menu; the eyebrow stays armed", async ({
    page,
  }) => {
    const part = await seedBodiedPart(page);
    await page.goto(`/parts/${part.id}`);
    await expect(page.getByTestId("prop-volume")).toContainText("6,000", {
      timeout: 30_000,
    });
    const trigger = page.getByTestId("inspect-more");
    await expect(trigger).not.toHaveAttribute("data-active", "true");
    await trigger.click();
    const row = page.getByTestId("section-tool");
    await expect(row).toHaveAttribute("aria-checked", "false");
    await row.click();
    await expect(page.getByTestId("section-panel")).toBeVisible();
    // Closed, the menu leaves the state on the band: the eyebrow is armed.
    await expect(trigger).toHaveAttribute("data-active", "true");
    await trigger.click();
    await expect(row).toHaveAttribute("aria-checked", "true");
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/toolbar-inspect-menu/band-1280-inspect-open.png`,
    });
  });
});

test.describe("a finger at 1024", () => {
  test.use({ hasTouch: true, viewport: { width: 1024, height: 768 } });

  test("Fillet and Hole are one tap, and Shell is two", async ({ page }) => {
    const { token } = await seedSession(page);
    const part = await createPartViaApi(page, token, "By finger");
    await seedCube(page, token, part.id);
    await page.goto(`/parts/${part.id}`);
    await expect(page.getByTestId("new-shell")).toBeEnabled({
      timeout: 60_000,
    });

    for (const id of ["new-fillet", "new-hole"]) {
      await page.getByTestId(id).tap();
      await expect(page.locator("[data-editor-card]")).toBeVisible();
      await page.getByTestId("in-command-cancel").tap();
      await expect(page.locator("[data-editor-card]")).toHaveCount(0);
    }
    // No room for the rest of Modify: they are in its menu, by name.
    await expect(page.getByTestId("new-shell")).toBeHidden();
    await page.getByTestId("modify-more").tap();
    await page.getByRole("menuitem", { name: /^Shell/ }).tap();
    await expect(page.getByTestId("shell-editor")).toBeVisible();
    await page.getByTestId("in-command-cancel").tap();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/band-1024.png` });
  });
});

test.describe("an open command at 1024", () => {
  test.use({ viewport: { width: 1024, height: 768 } });

  /** 80 characters, the longest a sensible name gets. */
  const LONG =
    "Mounting boss for the left gearbox housing, bearing side ".padEnd(80, "x");

  test("long names are cut, and Cancel and OK stay where they are", async ({
    page,
  }) => {
    const { token } = await seedSession(page);
    const part = await createPartViaApi(page, token, LONG);
    await createFeature(page, token, part.id, {
      name: "Sketch1",
      feature: { type: "sketch", version: 1, params: SQUARE_20 },
      expected_tree_version: 0,
    });
    await page.goto(`/parts/${part.id}`);
    await expect(page.getByTestId("new-extrude")).toBeEnabled();
    // The groups are folded at this width; the keys are not.
    await page.keyboard.press("e");
    await page.getByTestId("extrude-distance").press("Enter");
    await expect(page.getByTestId("body-inspector")).toBeAttached({
      timeout: 30_000,
    });

    const cells = async () => {
      const out: number[] = [];
      for (const id of ["in-command-cancel", "in-command-ok"]) {
        const cell = page.getByTestId(id);
        // On top at its own middle: nothing lies over it.
        await cell.click({ trial: true, force: false });
        const box = (await cell.boundingBox())!;
        out.push(box.x, box.width);
      }
      const search = await page
        .getByTestId("command-search-button")
        .boundingBox();
      expect(out[2]! + out[3]!).toBeLessThanOrEqual(search!.x + 0.5);
      return out;
    };
    // Nothing picked: the reference.
    await page.keyboard.press("Escape");
    const clear = page.getByTestId("band-scope-clear");
    if (await clear.isVisible()) await clear.click();
    await page.keyboard.press("e");
    await expect(page.getByTestId("extrude-editor")).toBeVisible();
    const bare = await cells();
    await page.getByTestId("in-command-cancel").click();

    // The same feature under its long name, picked.
    const tree = await page.request.get(`/api/v1/parts/${part.id}/features`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const { features, tree_version } = (await tree.json()) as {
      features: { id: string }[];
      tree_version: number;
    };
    const renamed = await page.request.patch(
      `/api/v1/parts/${part.id}/features/${features[1]!.id}`,
      {
        data: { name: LONG, expected_tree_version: tree_version },
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    expect(renamed.ok(), await renamed.text()).toBe(true);
    await page.reload();
    await expect(page.getByTestId("new-pattern")).toBeEnabled({
      timeout: 30_000,
    });
    await page.getByTestId("feature-select-1").click();
    await expect(page.getByTestId("band-scope-subject")).toHaveText(LONG);
    await page.getByTestId("modify-more").click();
    await page.getByRole("menuitem", { name: /Pattern|Repeat/ }).click();
    const scope = page.getByTestId("in-command-scope-subject");
    await expect(scope).toHaveAttribute("title", LONG);
    expect(await cells()).toEqual(bare);

    // Pattern's own "Repeats" cuts the name too, and keeps both choices.
    const card = (await page.locator("[data-editor-card]").boundingBox())!;
    for (const id of ["pattern-scope-features", "pattern-scope-body"]) {
      const box = (await page.getByTestId(id).boundingBox())!;
      expect(box.width).toBeGreaterThan(40);
      expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width);
    }
    await expect(page.getByTestId("pattern-scope-features")).toHaveAttribute(
      "title",
      new RegExp(LONG.trim()),
    );
  });

  test("Escape gives the keyboard back to the tool, or to its menu", async ({
    page,
  }) => {
    const { token } = await seedSession(page);
    const part = await createPartViaApi(page, token, "Keys");
    await createFeature(page, token, part.id, {
      name: "Sketch1",
      feature: { type: "sketch", version: 1, params: SQUARE_20 },
      expected_tree_version: 0,
    });
    await page.goto(`/parts/${part.id}`);
    await expect(page.getByTestId("new-extrude")).toBeEnabled();
    const more = page.getByTestId("create-more");
    await more.focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("new-pipe").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("pipe-editor")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("pipe-editor")).toHaveCount(0);
    await expect(more).toBeFocused();

    await page.getByTestId("new-extrude").press("Enter");
    await expect(page.getByTestId("extrude-editor")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("extrude-editor")).toHaveCount(0);
    await expect(page.getByTestId("new-extrude")).toBeFocused();
  });
});
