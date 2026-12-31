/**
 * SINGLE FACES IN THEIR OWN COLOUR (APPEARANCE-PER-FACE), as a machinist's
 * drawing marks them: a housing whose sealing face and bore are coloured.
 *
 * The top and the bore are picked in the viewport and coloured; a slot is then
 * cut across the top, and both pieces keep the colour; undo takes back the
 * slot, then one colour, then the other, and redo returns them; the STEP says
 * which faces they are; and an assembly draws the part's colours, on its own
 * and inside a sub-assembly.
 */
import { expect, test, type Page } from "./fixtures";

import { installSceneProbe, waitForCameraStill } from "./invariants";
import { createFeature, rectangleSketch } from "./partSeed";
import {
  createPartViaApi,
  distinctCanvasColors,
  expectHistoryGates,
  SCREENSHOT_DIR,
  seedSession,
  waitForFrames,
} from "./support";
import { screenOfOcct } from "./worldScreen";

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

const SHOTS = `${SCREENSHOT_DIR}/face-appearance`;
const W = 100;
const D = 70;
const H = 30;
const BORE_R = 18;
/** On the top face, clear of the bore; and high on the bore's far wall. */
const TOP_AT = [12, D / 2, H] as const;
const BORE_AT = [
  W / 2 - BORE_R * Math.SQRT1_2,
  D / 2 + BORE_R * Math.SQRT1_2,
  H - 4,
] as const;
const SEALING = "c2552e";
const MACHINED = "2e6db4";

/** Adds a sketch and an extrusion of it to the part. */
async function addExtrude(
  page: Page,
  token: string,
  partId: string,
  name: string,
  sketch: unknown,
  extrude: object,
): Promise<void> {
  const tree = await page.request.get(`/api/v1/parts/${partId}/features`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const drawn = await createFeature(page, token, partId, {
    name: `${name} sketch`,
    feature: { type: "sketch", version: 1, params: sketch },
    expected_tree_version: ((await tree.json()) as { tree_version: number })
      .tree_version,
  });
  await createFeature(page, token, partId, {
    name,
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: drawn.feature.id },
        direction: "normal",
        ...extrude,
      },
    },
    expected_tree_version: drawn.tree_version,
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

/** Lit pixels that lean red (the sealing face) or blue (the bore). */
async function painted(page: Page): Promise<{ red: number; blue: number }> {
  return page.evaluate(() => {
    const out = { red: 0, blue: 0 };
    const canvas = document.querySelector<HTMLCanvasElement>(
      '[data-testid="viewport"] canvas',
    );
    if (!canvas) return out;
    const probe = document.createElement("canvas");
    probe.width = canvas.width;
    probe.height = canvas.height;
    const ctx = probe.getContext("2d");
    if (!ctx) return out;
    ctx.drawImage(canvas, 0, 0);
    const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] ?? 0;
      const b = data[i + 2] ?? 0;
      if (r - b > 80) out.red += 1;
      else if (b - r > 60 && b > 90) out.blue += 1;
    }
    return out;
  });
}

const reds = async (page: Page) => (await painted(page)).red;
const blues = async (page: Page) => (await painted(page)).blue;

async function clickAt(page: Page, point: readonly [number, number, number]) {
  const at = await screenOfOcct(page, point);
  await page.mouse.move(at.x - 5, at.y - 5);
  await page.mouse.move(at.x, at.y, { steps: 4 });
  await waitForFrames(page, 3);
  await page.mouse.click(at.x, at.y);
}

async function colour(page: Page, swatch: string) {
  const button = page.getByTestId(`appearance-swatch-${swatch}`);
  await expect(button).toBeEnabled({ timeout: 20_000 });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true", {
    timeout: 20_000,
  });
}

test("a machined face keeps its colour through an edit, undo and an assembly", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await installSceneProbe(page);
  const account = await seedSession(page);
  const auth = { Authorization: `Bearer ${account.token}` };
  const part = await createPartViaApi(page, account.token, "Bearing housing");
  await addExtrude(
    page,
    account.token,
    part.id,
    "Body",
    rectangleSketch(0, 0, W, D),
    { distance_mm: H, operation: "add" },
  );
  await addExtrude(
    page,
    account.token,
    part.id,
    "Bore",
    {
      plane: { kind: "datum_plane", plane: "XY" },
      entities: [
        {
          id: "c1",
          kind: "circle",
          center: { x: W / 2, y: D / 2 },
          radius: BORE_R,
        },
      ],
      constraints: [],
    },
    { distance_mm: H, operation: "cut", extent: "through_all_both" },
  );
  await openPart(page, part.id);
  expect(await reds(page)).toBeLessThan(200);

  // The top face, picked and coloured; then the bore wall.
  await page.getByTestId("modify-more").click();
  await page.getByTestId("appearance-tool").click();
  await page.getByTestId("appearance-scope-faces").click();
  const target = page.getByTestId("appearance-faces");
  await expect(target).toHaveAttribute("data-count", "0");
  await expect(
    page.getByTestId("appearance-look-steel_machined"),
  ).toBeDisabled();
  await waitForFrames(page, 6);
  await clickAt(page, TOP_AT);
  await expect(target).toHaveText(/^1 face selected/);
  await colour(page, SEALING);
  await expect
    .poll(() => reds(page), { timeout: 20_000 })
    .toBeGreaterThan(9000);
  await page.keyboard.press("Escape");
  await expect(target).toHaveAttribute("data-count", "0");

  await clickAt(page, BORE_AT);
  await expect(target).toHaveAttribute("data-count", "1");
  await colour(page, MACHINED);
  await expect
    .poll(() => blues(page), { timeout: 20_000 })
    .toBeGreaterThan(900);
  await page.getByTestId("appearance-faces-clear").click();
  await page.getByTestId("appearance-scope-bodies").click();
  await expect(page.getByTestId("appearance-face-notes")).toContainText(
    "2 faces keep their own color over their body's.",
  );
  await page.mouse.move(5, 400);
  await waitForFrames(page, 6);
  await page.screenshot({ path: `${SHOTS}/01-machined-faces.png` });

  // The STEP says which faces: two coloured, the body itself not.
  const step = async () => {
    const got = await page.request.post(
      `/api/v1/parts/${part.id}/export?format=step`,
      { headers: auth },
    );
    expect(got.ok(), await got.text()).toBe(true);
    return (await got.text()).match(/COLOUR_RGB\(/g)?.length ?? 0;
  };
  expect(await step()).toBe(2);

  // A slot cut across the top: both pieces are still the sealing face.
  await addExtrude(
    page,
    account.token,
    part.id,
    "Slot",
    {
      ...rectangleSketch(W / 2 - 6, H - 6, 12, 12),
      plane: { kind: "datum_plane", plane: "XZ" },
    },
    { distance_mm: 1, operation: "cut", extent: "through_all_both" },
  );
  await openPart(page, part.id);
  await expect
    .poll(() => reds(page), { timeout: 20_000 })
    .toBeGreaterThan(6000);
  await page.getByTestId("modify-more").click();
  await page.getByTestId("appearance-tool").click();
  await expect(page.getByTestId("appearance-face-notes")).toContainText(
    "3 faces keep",
  );
  await page.mouse.move(5, 400);
  await waitForFrames(page, 6);
  await page.screenshot({ path: `${SHOTS}/02-slot-keeps-the-colour.png` });
  await page.getByTestId("appearance-close").click();

  // Undo: the slot (its cut, its sketch), then the bore's colour, then the top's.
  const undo = page.getByTestId("undo-button");
  const redo = page.getByTestId("redo-button");
  const steps = async (button: typeof undo, count: number) => {
    for (let n = 0; n < count; n += 1) {
      await expect(button).toBeEnabled({ timeout: 30_000 });
      await button.click();
      await waitForFrames(page, 2);
      await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
        timeout: 30_000,
      });
    }
  };
  await steps(undo, 2);
  await expect
    .poll(() => reds(page), { timeout: 20_000 })
    .toBeGreaterThan(9000);
  await expect
    .poll(() => blues(page), { timeout: 20_000 })
    .toBeGreaterThan(900);
  await steps(undo, 1);
  await expect.poll(() => blues(page), { timeout: 20_000 }).toBeLessThan(200);
  expect(await reds(page)).toBeGreaterThan(9000);
  await steps(undo, 1);
  await expect.poll(() => reds(page), { timeout: 20_000 }).toBeLessThan(200);
  await expectHistoryGates(page, { undo: true, redo: true });
  await steps(redo, 2);
  await expect
    .poll(() => reds(page), { timeout: 20_000 })
    .toBeGreaterThan(9000);
  await expect
    .poll(() => blues(page), { timeout: 20_000 })
    .toBeGreaterThan(900);

  // In an assembly: on its own, and inside a sub-assembly.
  const assemble = async (
    name: string,
    parts: readonly { kind: string; ref: string; x: number }[],
  ) => {
    const created = await page.request.post("/api/v1/assemblies", {
      data: { name },
      headers: auth,
    });
    expect(created.ok(), await created.text()).toBe(true);
    const made = (await created.json()) as { id: string; doc_version: number };
    let version = made.doc_version;
    for (const [index, one] of parts.entries()) {
      const added = await page.request.post(
        `/api/v1/assemblies/${made.id}/instances`,
        {
          data: {
            expected_version: version,
            ref_document_id: one.ref,
            ref_document_kind: one.kind,
            name: `${one.kind === "part" ? "Housing" : "Pair"} <${index + 1}>`,
            grounded: true,
            placement: {
              position: { x: one.x, y: 0, z: 0 },
              orientation: { x: 0, y: 0, z: 0, w: 1 },
            },
          },
          headers: auth,
        },
      );
      expect(added.ok(), await added.text()).toBe(true);
      version = ((await added.json()) as { doc_version: number }).doc_version;
    }
    return made.id;
  };
  const inner = await assemble("Spare", [{ kind: "part", ref: part.id, x: 0 }]);
  const outer = await assemble("Gearbox", [
    { kind: "part", ref: part.id, x: 0 },
    { kind: "assembly", ref: inner, x: 130 },
  ]);
  const open = async (id: string, rows: number) => {
    await page.goto(`/assemblies/${id}`);
    await expect(page.getByTestId("instance-row")).toHaveCount(rows, {
      timeout: 30_000,
    });
    await expect
      .poll(() => reds(page), { timeout: 60_000 })
      .toBeGreaterThan(4000);
    await expect
      .poll(() => blues(page), { timeout: 30_000 })
      .toBeGreaterThan(300);
  };
  await open(inner, 1);
  await open(outer, 2);
  await page.mouse.move(5, 400);
  await waitForFrames(page, 6);
  // Both halves of the picture have the colour: the part and the sub-assembly.
  const sides = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(
      '[data-testid="viewport"] canvas',
    )!;
    const probe = document.createElement("canvas");
    probe.width = canvas.width;
    probe.height = canvas.height;
    const ctx = probe.getContext("2d")!;
    ctx.drawImage(canvas, 0, 0);
    const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
    const at: number[] = [];
    for (let i = 0; i < data.length; i += 4) {
      if ((data[i] ?? 0) - (data[i + 2] ?? 0) > 80)
        at.push((i / 4) % probe.width);
    }
    const middle = probe.width / 2;
    return {
      left: at.filter((x) => x < middle).length,
      right: at.filter((x) => x >= middle).length,
    };
  });
  expect(sides.left).toBeGreaterThan(1500);
  expect(sides.right).toBeGreaterThan(1500);
  await page.screenshot({ path: `${SHOTS}/03-in-an-assembly.png` });
});
