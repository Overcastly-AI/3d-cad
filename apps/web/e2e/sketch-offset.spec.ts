import { expect, test, type Page } from "./fixtures";

import { createPartViaApi, SCREENSHOT_DIR, seedSession } from "./support";

/**
 * Sketch offset (BACKLOG #3; SKETCH-OFFSET-CHAIN): the rib/web/wall-profile
 * tool. A click on a curve offsets the chain joined to it at a driving
 * distance, previewed live by the real geometry endpoint
 * (`/geometry/sketch/offset-chain`) through the gateway; Enter appends the
 * copies and the offset constraint that keeps them on the chain. Real stack:
 * gateway + documents + geometry, no mocks.
 *
 * Contrast with trim/extend: offset never rewrites the source — the result
 * carries ONLY the new curves, which the client APPENDS (source unchanged).
 */

interface Pt {
  x: number;
  y: number;
}
interface SketchLine {
  id: string;
  kind: string;
  start: Pt;
  end: Pt;
}

/** Perpendicular distance of point `q` from the infinite line through a→b. */
function perpDistance(a: Pt, b: Pt, q: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return Number.NaN;
  // |(q − a) × dir| — signed magnitude off the directed line.
  return Math.abs(((q.x - a.x) * dy - (q.y - a.y) * dx) / len);
}

async function drawLine(page: Page, a: Pt, b: Pt): Promise<void> {
  await page.keyboard.press("l");
  await expect(page.getByTestId("tool-line")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.mouse.click(a.x, a.y);
  await page.mouse.move(b.x, b.y);
  await page.mouse.click(b.x, b.y);
}

async function drawCircle(page: Page, center: Pt, rim: Pt): Promise<void> {
  await page.keyboard.press("c");
  await expect(page.getByTestId("tool-circle")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.mouse.click(center.x, center.y);
  await page.mouse.move(rim.x, rim.y);
  await page.mouse.click(rim.x, rim.y);
}

test.describe("sketch offset", () => {
  test("offset a line +2 mm; a NEW parallel line is appended and the sketch solves", async ({
    page,
  }) => {
    // Two geometry round trips (preview, then the save's evaluate).
    test.setTimeout(120_000);
    const account = await seedSession(page);
    const part = await createPartViaApi(page, account.token, "Offset plate");
    await page.goto(`/parts/${part.id}`);

    await page.getByTestId("new-sketch").click();
    await page.getByTestId("plane-XY").click();
    await expect(page.getByTestId("sketch-step")).toHaveText("On XY");

    // One horizontal line (e1).
    await drawLine(page, { x: 620, y: 500 }, { x: 980, y: 500 });
    await expect(page.getByTestId("sketch-save")).toContainText("1 entity");

    // Arm Offset (F) — an empty-selection tool, like trim/extend.
    await page.keyboard.press("f");
    await expect(page.getByTestId("tool-offset")).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Aim at the line, then click to open the inline signed-distance editor —
    // founder "before".
    await page.mouse.move(800, 500);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/sketch-offset-before.png`,
    });
    await page.mouse.click(800, 500);
    await expect(page.getByTestId("offset-editor")).toBeVisible();

    // Type the distance: the panel previews it through the geometry service.
    const offsetResponse = page.waitForResponse(
      (r) =>
        r.url().includes("/geometry/sketch/offset-chain") &&
        r.request().method() === "POST" &&
        (r.request().postDataJSON() as { distance_mm: number }).distance_mm ===
          2,
    );
    await page.getByTestId("offset-input").fill("2");
    const offset = await offsetResponse;
    expect(offset.status()).toBe(200);

    const req = offset.request().postDataJSON() as {
      seed: string;
      distance_mm: number;
      entities: SketchLine[];
    };
    const body = (await offset.json()) as {
      entities: SketchLine[];
      constraint: { kind: string; source: string[]; entities: string[] };
    };
    // The result carries ONLY the new curve (source NOT echoed), and the
    // constraint that keeps it on its source.
    expect(body.entities).toHaveLength(1);
    expect(body.constraint).toMatchObject({
      kind: "offset",
      source: [req.seed],
      entities: [body.entities[0]?.id],
    });
    await expect(page.getByTestId("offset-status")).toContainText("1 curve");
    await page.getByTestId("offset-apply").click();
    const source = req.entities.find((e) => e.id === req.seed) as SketchLine;
    const created = body.entities[0] as SketchLine;
    expect(created.kind).toBe("line");
    expect(created.id).not.toBe(source.id); // fresh id, no collision
    // The new line runs parallel at the offset distance (|distance| = 2 mm).
    expect(perpDistance(source.start, source.end, created.start)).toBeCloseTo(
      2,
      1,
    );
    expect(perpDistance(source.start, source.end, created.end)).toBeCloseTo(
      2,
      1,
    );

    // Appended, not swapped: the buffer grew from 1 → 2 and the note is honest.
    await expect(page.getByTestId("sketch-edit-note")).toContainText("Offset");
    await expect(page.getByTestId("sketch-save")).toContainText("2 entities");
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/sketch-offset-after.png`,
    });

    // Save → the sketch persists and STILL SOLVES. The workspace may already
    // have stored and evaluated the sketch on the edit, so the part is asked
    // directly rather than by waiting for the save's own evaluate.
    await page.getByTestId("sketch-save").click();
    await expect(page.getByTestId("sketch-strip")).toHaveCount(0, {
      timeout: 30_000,
    });
    const evalResponse = await page.request.post(
      `/api/v1/parts/${part.id}/evaluate`,
      { headers: { Authorization: `Bearer ${account.token}` } },
    );
    expect(evalResponse.status()).toBe(200);
    const evalBody = (await evalResponse.json()) as {
      features: Array<{ status: string; data: { kind: string } | null }>;
    };
    expect(evalBody.features[0]?.status).toBe("ok");
    expect(evalBody.features[0]?.data?.kind).toBe("solved_sketch");
    await expect(page.getByTestId("eval-status")).toHaveText("Solved");
  });

  test("offsetting a circle inward past its radius reads as a clean message, not a crash", async ({
    page,
  }) => {
    const account = await seedSession(page);
    const part = await createPartViaApi(page, account.token, "Offset ring");
    await page.goto(`/parts/${part.id}`);

    await page.getByTestId("new-sketch").click();
    await page.getByTestId("plane-XY").click();
    await expect(page.getByTestId("sketch-step")).toHaveText("On XY");

    // A small circle (e1); rim at angle 0 for an easy pick.
    await drawCircle(page, { x: 800, y: 500 }, { x: 830, y: 500 });
    await expect(page.getByTestId("sketch-save")).toContainText("1 entity");

    // Offset inward (Flip: a closed chain goes outward by default) by far
    // more than the radius → the radius collapses to ≤ 0.
    await page.keyboard.press("f");
    await page.mouse.click(830, 500);
    await expect(page.getByTestId("offset-editor")).toBeVisible();
    await page.getByTestId("offset-flip").click();
    const offsetResponse = page.waitForResponse(
      (r) =>
        r.url().includes("/geometry/sketch/offset-chain") &&
        r.request().method() === "POST" &&
        (r.request().postDataJSON() as { distance_mm: number }).distance_mm ===
          500,
    );
    await page.getByTestId("offset-input").fill("500");
    const offset = await offsetResponse;
    expect(offset.status()).toBe(422);

    // The degenerate result surfaces as a legible message in the panel, and
    // the panel will not commit it — no append, no crash.
    await expect(page.getByTestId("offset-status")).toContainText("collapses");
    await expect(page.getByTestId("offset-apply")).toBeDisabled();
    await page.getByTestId("offset-input").press("Enter");
    await expect(page.getByTestId("sketch-save")).toContainText("1 entity");
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/sketch-offset-degenerate.png`,
    });
  });
});

test.describe("sketch offset — small laptop (1280×800)", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("offset tool stays reachable; founder screenshot", async ({ page }) => {
    const account = await seedSession(page);
    const part = await createPartViaApi(page, account.token, "Offset laptop");
    await page.goto(`/parts/${part.id}`);

    await page.getByTestId("new-sketch").click();
    await page.getByTestId("plane-XY").click();
    await drawLine(page, { x: 460, y: 420 }, { x: 780, y: 420 });

    await expect(page.getByTestId("tool-offset")).toBeVisible();
    await page.keyboard.press("f");
    await page.mouse.click(620, 420);
    await expect(page.getByTestId("offset-editor")).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/sketch-offset-laptop.png`,
    });
  });
});
