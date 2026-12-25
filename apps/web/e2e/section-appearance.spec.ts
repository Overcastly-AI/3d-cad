/**
 * SECTION VIEW + APPEARANCES (benchmark 2026-12, item 11): "no way to look
 * inside the enclosure to check the ribs or the hole depth, and every part is
 * the same grey."
 *
 * Fixture: the reference run's enclosure (80 x 60 x 40, shelled to a 2 mm
 * wall, top open) with three 1.2 mm ribs 14 mm tall across its floor at
 * x = 20/40/60, and a Ø8 x 30 bolt. Both are built through the real gateway.
 *
 * 0. Opening: the section opens through the middle of the enclosure, and set
 *    on its front face (offset 0) the cut face draws whole, steady, and stops
 *    a pick.
 * 1. Section: the enclosure is cut through its ribs on the front (XZ) plane,
 *    the cut is CAPPED (cut-steel pixels where the walls and ribs are sliced),
 *    a pick passes through what the section removed, nothing about the part
 *    changes (volume, tree), and the section is still there after a reload.
 * 2. Appearances: the enclosure is coloured Plastic and the bolt a custom
 *    colour; the STEP carries the colour, and the bracket assembly draws both
 *    parts in theirs.
 */
import { section } from "@loft/design/tokens";

import { expect, test, type Page } from "./fixtures";

import {
  installSceneProbe,
  namedWorldBox,
  waitForCameraStill,
} from "./invariants";
import { createFeature, rectangleSketch } from "./partSeed";
import { D, H, seedEnclosure, W, WALL } from "./shelledBox";
import {
  countTokenPixels,
  createPartViaApi,
  distinctCanvasColors,
  SCREENSHOT_DIR,
  seedSession,
  waitForFrames,
} from "./support";

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

const SHOTS = `${SCREENSHOT_DIR}/section-appearance`;
const RIB_XS = [20, 40, 60] as const;
const RIB_WIDTH = 1.2;
const RIB_HEIGHT = 14;

/** Three rib rectangles in one XY sketch, each with its own entity ids. */
function ribSketch() {
  const entities: unknown[] = [];
  const constraints: unknown[] = [];
  RIB_XS.forEach((x, rib) => {
    const one = rectangleSketch(
      x - RIB_WIDTH / 2,
      WALL / 2,
      RIB_WIDTH,
      D - WALL,
    );
    const rename = (id: string) => `r${rib}${id}`;
    for (const entity of one.entities) {
      entities.push({ ...entity, id: rename(entity.id) });
    }
    for (const constraint of one.constraints) {
      const c = constraint as Record<string, unknown>;
      const out: Record<string, unknown> = { ...c };
      for (const key of ["a", "b", "point"] as const) {
        const ref = c[key] as { entity: string; point: string } | undefined;
        if (ref !== undefined)
          out[key] = { ...ref, entity: rename(ref.entity) };
      }
      if (typeof c.entity === "string") out.entity = rename(c.entity);
      constraints.push(out);
    }
  });
  return { plane: { kind: "datum_plane", plane: "XY" }, entities, constraints };
}

async function treeVersion(page: Page, token: string, partId: string) {
  const response = await page.request.get(`/api/v1/parts/${partId}/features`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return ((await response.json()) as { tree_version: number }).tree_version;
}

/** The enclosure with its ribs. */
async function seedRibbedEnclosure(page: Page, token: string, partId: string) {
  await seedEnclosure(page, token, partId);
  const sketch = await createFeature(page, token, partId, {
    name: "Ribs sketch",
    feature: { type: "sketch", version: 1, params: ribSketch() },
    expected_tree_version: await treeVersion(page, token, partId),
  });
  await createFeature(page, token, partId, {
    name: "Ribs",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketch.feature.id },
        distance_mm: RIB_HEIGHT,
        operation: "add",
        direction: "normal",
      },
    },
    expected_tree_version: sketch.tree_version,
  });
}

/** A Ø8 x 30 bolt shank. */
async function seedBolt(page: Page, token: string, partId: string) {
  const sketch = await createFeature(page, token, partId, {
    name: "Sketch1",
    feature: {
      type: "sketch",
      version: 1,
      params: {
        plane: { kind: "datum_plane", plane: "XY" },
        entities: [
          { id: "c1", kind: "circle", center: { x: 0, y: 0 }, radius: 4 },
        ],
        constraints: [],
      },
    },
    expected_tree_version: 0,
  });
  await createFeature(page, token, partId, {
    name: "Shank",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketch.feature.id },
        distance_mm: 30,
        operation: "add",
        direction: "normal",
      },
    },
    expected_tree_version: sketch.tree_version,
  });
}

async function openPart(page: Page, partId: string): Promise<void> {
  await page.goto(`/parts/${partId}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 90_000,
  });
  await expect
    .poll(() => distinctCanvasColors(page), { timeout: 30_000 })
    .toBeGreaterThan(24);
  await waitForCameraStill(page);
  await waitForFrames(page, 4);
}

/**
 * Pixels whose hue leans hard one way: `blue` (b well over r), `red` (r well
 * over b). The default machined grey leans neither way, so a count here is a
 * coloured body on screen and nothing else.
 */
async function huePixels(page: Page, hue: "blue" | "red"): Promise<number> {
  return page.evaluate((wanted) => {
    let count = 0;
    for (const canvas of document.querySelectorAll<HTMLCanvasElement>(
      '[data-testid="viewport"] canvas',
    )) {
      const probe = document.createElement("canvas");
      probe.width = canvas.width;
      probe.height = canvas.height;
      const ctx = probe.getContext("2d");
      if (!ctx) continue;
      ctx.drawImage(canvas, 0, 0);
      const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i] ?? 0;
        const b = data[i + 2] ?? 0;
        if (wanted === "blue" ? b - r > 80 && b > 110 : r - b > 80) count += 1;
      }
    }
    return count;
  }, hue);
}

/**
 * Where kernel (x, z) lands in the FRONT orthographic view, read off the
 * lit body's own pixels: the enclosure's front face fills a W x H rectangle.
 */
async function frontPoint(
  page: Page,
  x: number,
  z: number,
): Promise<{ x: number; y: number }> {
  const rect = await litRect(page);
  return {
    x: rect.left + (x / W) * (rect.right - rect.left),
    y: rect.bottom - (z / H) * (rect.bottom - rect.top),
  };
}

/** The screen box of the lit body's pixels. */
async function litRect(
  page: Page,
): Promise<{ left: number; right: number; top: number; bottom: number }> {
  const rect = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(
      '[data-testid="viewport"] canvas',
    );
    if (!canvas) return null;
    const probe = document.createElement("canvas");
    probe.width = canvas.width;
    probe.height = canvas.height;
    const ctx = probe.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(canvas, 0, 0);
    const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (let y = 0; y < probe.height; y += 2) {
      for (let px = 0; px < probe.width; px += 2) {
        const i = (y * probe.width + px) * 4;
        if ((data[i] ?? 0) > 140 && (data[i + 1] ?? 0) > 140) {
          x0 = Math.min(x0, px);
          x1 = Math.max(x1, px);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
      }
    }
    const box = canvas.getBoundingClientRect();
    const k = box.width / probe.width;
    return {
      left: box.left + x0 * k,
      right: box.left + x1 * k,
      top: box.top + y0 * k,
      bottom: box.top + y1 * k,
    };
  });
  if (rect === null || !Number.isFinite(rect.left)) {
    throw new Error("the enclosure is not on screen");
  }
  return rect;
}

async function hoveredFace(page: Page): Promise<string | null> {
  return page.getByTestId("viewport").getAttribute("data-hovered-face");
}

test("the enclosure is sectioned through its ribs, capped, and still picks", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await installSceneProbe(page);
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, "Enclosure");
  await seedRibbedEnclosure(page, account.token, part.id);
  await openPart(page, part.id);
  const volume = await page.getByTestId("prop-volume").textContent();
  const features = await treeVersion(page, account.token, part.id);

  // Front view: the front wall hides the ribs entirely.
  await page.getByTestId("view-front").click();
  await expect(page.getByTestId("viewport")).toHaveAttribute(
    "data-view",
    "front",
    { timeout: 20_000 },
  );
  await waitForCameraStill(page);
  await waitForFrames(page, 6);
  const above = await frontPoint(page, W / 2, 30);
  await page.mouse.move(above.x - 3, above.y - 3);
  await page.mouse.move(above.x, above.y, { steps: 3 });
  await expect(page.getByTestId("viewport")).toHaveAttribute(
    "data-hovered-face",
    /^\d+$/,
    { timeout: 10_000 },
  );
  const frontWall = await hoveredFace(page);
  expect(await namedWorldBox(page, "section-cap")).toBeNull();
  await page.screenshot({ path: `${SHOTS}/01-enclosure-front-before.png` });

  // Section on the front (XZ) plane, through the middle of the ribs. The XZ
  // normal is kernel -Y, so y = 30 is an offset of -30.
  await page.getByTestId("inspect-more").click();
  await page.getByTestId("section-tool").click();
  await expect(page.getByTestId("section-panel")).toBeVisible();
  await page.getByTestId("section-plane-XZ").click();
  const offset = page.getByTestId("section-offset");
  await offset.fill("-30");
  await offset.press("Enter");
  await expect(page.getByTestId("section-readout")).toHaveAttribute(
    "data-offset-mm",
    "-30",
  );
  await page.mouse.move(5, 400);
  await waitForFrames(page, 6);

  // The cap sits on the plane (scene z is kernel -y) ...
  const cap = await namedWorldBox(page, "section-cap");
  expect(cap, "the section is capped").not.toBeNull();
  expect(cap?.min[2]).toBeCloseTo(-D / 2, 3);
  expect(cap?.max[2]).toBeCloseTo(-D / 2, 3);
  // ... and draws solid material where the walls and ribs are cut: the
  // cut-steel fill, which nothing else in the scene uses.
  await expect
    .poll(() => countTokenPixels(page, section.capFill, 10), {
      timeout: 15_000,
    })
    .toBeGreaterThan(2_000);
  await page.screenshot({ path: `${SHOTS}/02-enclosure-sectioned-front.png` });

  // A pick passes through what the section removed: the same pixel now
  // addresses a face BEHIND the cut (the back wall), not the front wall.
  await page.mouse.move(above.x, above.y);
  await expect
    .poll(() => hoveredFace(page), { timeout: 10_000 })
    .not.toBe(frontWall);
  expect(await hoveredFace(page)).toMatch(/^\d+$/);

  // An iso look into the cut: the ribs in section across the floor.
  await page.mouse.move(5, 400);
  await page.getByTestId("view-iso").click();
  await waitForCameraStill(page);
  await waitForFrames(page, 6);
  await page.screenshot({ path: `${SHOTS}/03-enclosure-sectioned-iso.png` });

  // A view, not a feature: the part is exactly what it was.
  await expect(page.getByTestId("prop-volume")).toHaveText(volume ?? "");
  expect(await treeVersion(page, account.token, part.id)).toBe(features);

  // Remembered for this user and this part.
  await page.reload();
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 90_000,
  });
  await expect(page.getByTestId("section-panel")).toBeVisible();
  await expect(page.getByTestId("section-readout")).toHaveAttribute(
    "data-offset-mm",
    "-30",
  );
  await expect(page.getByTestId("section-plane-XZ")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect
    .poll(() => namedWorldBox(page, "section-cap"), { timeout: 20_000 })
    .not.toBeNull();

  // Off: no cap, the whole body again.
  await page.getByTestId("section-close").click();
  await expect(page.getByTestId("section-panel")).toBeHidden();
  await waitForFrames(page, 4);
  expect(await namedWorldBox(page, "section-cap")).toBeNull();
});

test("a section opens inside the part, and its cut face is solid", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await installSceneProbe(page);
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, "Enclosure");
  await seedEnclosure(page, account.token, part.id);
  await openPart(page, part.id);
  await page.getByTestId("inspect-more").click();
  await page.getByTestId("section-tool").click();

  // At once, through the middle, on every origin plane.
  const readout = page.getByTestId("section-readout");
  await expect(readout).toHaveAttribute("data-offset-mm", String(-D / 2));
  await page.getByTestId("section-plane-YZ").click();
  await expect(readout).toHaveAttribute("data-offset-mm", String(W / 2));
  await page.getByTestId("section-plane-XZ").click();
  await expect(readout).toHaveAttribute("data-offset-mm", String(-D / 2));

  await page.getByTestId("view-front").click();
  await expect(page.getByTestId("viewport")).toHaveAttribute(
    "data-view",
    "front",
    { timeout: 20_000 },
  );
  await waitForCameraStill(page);
  const offsetTo = async (mm: string) => {
    const field = page.getByTestId("section-offset");
    await field.fill(mm);
    await field.press("Enter");
    await expect(readout).toHaveAttribute("data-offset-mm", mm);
    await page.mouse.move(5, 400);
    await waitForFrames(page, 6);
    return countTokenPixels(page, section.capFill, 10);
  };
  // Half way into the 2 mm front wall the cut face is the whole front; ON the
  // front face it must draw exactly the same, not a flicker of both.
  const inWall = await offsetTo("-1");
  expect(inWall).toBeGreaterThan(20_000);
  const onFace = await offsetTo("0");
  expect(Math.abs(onFace - inWall) / inWall).toBeLessThan(0.02);

  // Solid: the pointer reaches no face behind it.
  const viewport = page.getByTestId("viewport");
  const box = (await viewport.boundingBox())!;
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(middle.x - 4, middle.y - 4);
  await page.mouse.move(middle.x, middle.y, { steps: 4 });
  await waitForFrames(page, 3);
  await expect(viewport).not.toHaveAttribute("data-hovered-face", /^\d+$/);
  // The control: past the wall, the same pixel is the back wall's.
  await offsetTo("-30");
  await page.mouse.move(middle.x - 4, middle.y - 4);
  await page.mouse.move(middle.x, middle.y, { steps: 4 });
  await expect(viewport).toHaveAttribute("data-hovered-face", /^\d+$/, {
    timeout: 10_000,
  });
});

test("nothing the section removed can be picked by a fillet", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await installSceneProbe(page);
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, "Enclosure");
  await seedRibbedEnclosure(page, account.token, part.id);
  await openPart(page, part.id);

  // From the top, the front wall's outer top edge (kernel y = 0) is the
  // bottom of the lit rectangle, with nothing but the floor plane beyond it.
  await page.getByTestId("view-top").click();
  await expect(page.getByTestId("viewport")).toHaveAttribute(
    "data-view",
    "top",
    { timeout: 20_000 },
  );
  await waitForCameraStill(page);
  await waitForFrames(page, 6);
  const rect = await litRect(page);
  // A third of the way along: clear of the edge's own mid-span mark.
  const frontEdge = {
    x: rect.left + (rect.right - rect.left) / 3,
    y: rect.bottom - 1,
  };

  const openFillet = async () => {
    await page.getByTestId("new-fillet").click();
    await expect(page.getByTestId("fillet-editor")).toBeVisible();
    await page.getByTestId("fillet-mode-pick").click();
    await expect(page.getByTestId("selected-count")).toHaveText(
      "No edges picked",
    );
    await expect
      .poll(() => page.locator('[data-testid^="edge-pick-"]').count(), {
        timeout: 20_000,
      })
      .toBeGreaterThan(0);
    await waitForFrames(page, 4);
  };
  const clickFrontEdge = async () => {
    await page.mouse.move(frontEdge.x, frontEdge.y - 40);
    await page.mouse.move(frontEdge.x, frontEdge.y, { steps: 4 });
    await waitForFrames(page, 3);
    await page.mouse.click(frontEdge.x, frontEdge.y);
  };

  // The control: unsectioned, that pixel picks the front edge.
  await openFillet();
  await clickFrontEdge();
  await expect(page.getByTestId("selected-count")).toHaveText("1 edge picked");
  await page.getByTestId("fillet-cancel").click();
  await expect(page.getByTestId("fillet-editor")).toBeHidden();

  // Section through the middle (removes kernel y < 30, the front half).
  await page.getByTestId("inspect-more").click();
  await page.getByTestId("section-tool").click();
  await page.getByTestId("section-plane-XZ").click();
  const offset = page.getByTestId("section-offset");
  await offset.fill("-30");
  await offset.press("Enter");
  await expect(page.getByTestId("section-readout")).toHaveAttribute(
    "data-offset-mm",
    "-30",
  );

  // The same click, sectioned, picks nothing: the edge is cut away.
  await openFillet();
  await clickFrontEdge();
  await waitForFrames(page, 3);
  await expect(page.getByTestId("selected-count")).toHaveText(
    "No edges picked",
  );
  // And no edge mark on the removed half is offered either.
  const marks = page.locator('[data-testid^="edge-pick-"]');
  await expect
    .poll(() => marks.count(), { timeout: 15_000 })
    .toBeGreaterThan(0);
  const removedMarks: string[] = [];
  const count = await marks.count();
  for (let i = 0; i < count; i += 1) {
    const mark = marks.nth(i);
    const label = (await mark.getAttribute("aria-label")) ?? "";
    const centre = label.match(
      /centered at (-?[\d.]+), (-?[\d.]+), (-?[\d.]+)/,
    );
    if (centre === null) continue;
    if (Number(centre[2]) < D / 2 - 0.5 && (await mark.isVisible())) {
      removedMarks.push(label);
    }
  }
  expect(removedMarks).toEqual([]);
  await page.getByTestId("fillet-cancel").click();
});

test("the enclosure and a bolt keep their appearances into the bracket assembly", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await installSceneProbe(page);
  const account = await seedSession(page);
  const auth = { Authorization: `Bearer ${account.token}` };
  const enclosure = await createPartViaApi(page, account.token, "Enclosure");
  await seedRibbedEnclosure(page, account.token, enclosure.id);
  const bolt = await createPartViaApi(page, account.token, "Bolt");
  await seedBolt(page, account.token, bolt.id);

  // An existing part loads in the default grey.
  await openPart(page, enclosure.id);
  expect(await huePixels(page, "blue")).toBeLessThan(200);

  // Plastic on the enclosure, from the Appearance panel.
  await page.getByTestId("modify-more").click();
  await page.getByTestId("appearance-tool").click();
  await expect(page.getByTestId("appearance-panel")).toBeVisible();
  await page.getByTestId("appearance-finish-plastic").click();
  await expect(page.getByTestId("appearance-finish-plastic")).toHaveAttribute(
    "aria-pressed",
    "true",
    { timeout: 15_000 },
  );
  await expect
    .poll(() => huePixels(page, "blue"), { timeout: 15_000 })
    .toBeGreaterThan(5_000);
  await page.screenshot({ path: `${SHOTS}/04-enclosure-plastic.png` });

  // Stored on the part, and written into the STEP as the body's colour.
  const stored = await page.request.get(`/api/v1/parts/${enclosure.id}`, {
    headers: auth,
  });
  const appearances = (
    (await stored.json()) as {
      appearances: { finish: string; color: string }[];
    }
  ).appearances;
  expect(appearances.map((a) => a.finish)).toEqual(["plastic"]);
  const step = await page.request.post(
    `/api/v1/parts/${enclosure.id}/export?format=step`,
    { headers: auth },
  );
  expect(step.ok(), await step.text()).toBe(true);
  expect(await step.text()).toContain("COLOUR_RGB");

  // A custom colour on the bolt.
  await openPart(page, bolt.id);
  await page.getByTestId("modify-more").click();
  await page.getByTestId("appearance-tool").click();
  await page.getByTestId("appearance-swatch-c2552e").click();
  await expect(page.getByTestId("appearance-swatch-c2552e")).toHaveAttribute(
    "aria-pressed",
    "true",
    { timeout: 15_000 },
  );
  await expect
    .poll(() => huePixels(page, "red"), { timeout: 15_000 })
    .toBeGreaterThan(2_000);

  // The bracket assembly: each part in its own appearance.
  const created = await page.request.post("/api/v1/assemblies", {
    data: { name: "Bracket" },
    headers: auth,
  });
  expect(created.ok(), await created.text()).toBe(true);
  const assembly = (await created.json()) as {
    id: string;
    doc_version: number;
  };
  let version = assembly.doc_version;
  for (const [ref, name, x] of [
    [enclosure.id, "Enclosure <1>", 0],
    [bolt.id, "Bolt <1>", 100],
  ] as const) {
    const added = await page.request.post(
      `/api/v1/assemblies/${assembly.id}/instances`,
      {
        data: {
          expected_version: version,
          ref_document_id: ref,
          ref_document_kind: "part",
          name,
          grounded: true,
          placement: {
            position: { x, y: 0, z: 0 },
            orientation: { x: 0, y: 0, z: 0, w: 1 },
          },
        },
        headers: auth,
      },
    );
    expect(added.ok(), await added.text()).toBe(true);
    version = ((await added.json()) as { doc_version: number }).doc_version;
  }
  await page.goto(`/assemblies/${assembly.id}`);
  await expect(page.getByTestId("instance-row")).toHaveCount(2, {
    timeout: 30_000,
  });
  await expect
    .poll(() => huePixels(page, "blue"), { timeout: 60_000 })
    .toBeGreaterThan(3_000);
  await expect
    .poll(() => huePixels(page, "red"), { timeout: 30_000 })
    .toBeGreaterThan(500);
  await waitForFrames(page, 4);
  await page.screenshot({
    path: `${SHOTS}/05-bracket-assembly-appearances.png`,
  });
});
