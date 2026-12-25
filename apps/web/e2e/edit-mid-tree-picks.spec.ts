import { expect, test, type Page } from "./fixtures";

import { installSceneProbe, waitForCameraStill } from "./invariants";
import { createFeature, rectangleSketch } from "./partSeed";
import {
  createPartViaApi,
  expectSeatsSettled,
  seedSession,
  waitForFrames,
} from "./support";

/**
 * Every editor that picks, opened on a feature in the MIDDLE of the tree: what
 * is offered, previewed and stored is the body before that feature, never the
 * finished part. Each part is an 80 x 60 x 10 plate, the feature under edit,
 * and a boss after it (40 x 60 x 25, over the plate's left half), so the
 * plate's top face and its long top edges exist whole only before the boss.
 */
test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(240_000);

type Params = Record<string, unknown>;
type Add = (name: string, type: string, params: Params) => Promise<string>;

interface Seeded {
  partId: string;
  auth: { Authorization: string };
}

const ref = (id: string) => ({ kind: "feature", feature_id: id });
const v = (x: number, y: number, z: number) => ({ x, y, z });

function extrude(profile: string, distance: number, more: Params = {}): Params {
  return {
    profile: ref(profile),
    distance_mm: distance,
    operation: "add",
    direction: "normal",
    ...more,
  };
}

function circles(at: readonly [number, number, number][], plane?: string) {
  return {
    plane: plane ? ref(plane) : { kind: "datum_plane", plane: "XY" },
    entities: at.map(([x, y, radius], i) => ({
      id: `c${i}`,
      kind: "circle",
      center: { x, y },
      radius,
    })),
    constraints: [],
  };
}

function face(
  owner: string,
  centroid: ReturnType<typeof v>,
  normal: ReturnType<typeof v>,
  area: number,
) {
  return {
    kind: "subshape",
    feature_id: owner,
    subshape_type: "face",
    selector: {
      selector_version: 1,
      signature: {
        subshape_type: "face",
        surface: "plane",
        area_mm2: area,
        centroid,
        normal,
      },
    },
  };
}

function edge(owner: string, a: ReturnType<typeof v>, b: ReturnType<typeof v>) {
  return {
    kind: "subshape",
    feature_id: owner,
    subshape_type: "edge",
    selector: {
      selector_version: 1,
      signature: {
        subshape_type: "edge",
        curve: "line",
        end_a: a,
        end_b: b,
        midpoint: v((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2),
        length_mm: Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z),
      },
    },
  };
}

const bottomOf = (plate: string) =>
  face(plate, v(40, 30, 0), v(0, 0, -1), 4800);

/** Build a part through the API, open it, and wait for it to solve. */
async function open(
  page: Page,
  build: (add: Add) => Promise<void>,
): Promise<Seeded> {
  await installSceneProbe(page);
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Bracket");
  let version = 0;
  await build(async (name, type, params) => {
    const made = await createFeature(page, token, part.id, {
      name,
      feature: { type, version: 1, params },
      expected_tree_version: version,
    });
    version = made.tree_version;
    return made.feature.id;
  });
  await page.goto(`/parts/${part.id}`);
  await solved(page);
  await waitForCameraStill(page);
  return { partId: part.id, auth: { Authorization: `Bearer ${token}` } };
}

const plate = async (add: Add) =>
  add(
    "Plate",
    "extrude",
    extrude(
      await add("Plate sketch", "sketch", rectangleSketch(0, 0, 80, 60)),
      10,
    ),
  );

const boss = async (add: Add) =>
  add(
    "Boss",
    "extrude",
    extrude(
      await add("Boss sketch", "sketch", rectangleSketch(0, 0, 40, 60)),
      25,
    ),
  );

async function solved(page: Page): Promise<void> {
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 90_000,
  });
}

async function edit(page: Page, name: string, editor: string): Promise<void> {
  await page
    .getByTestId("feature-row")
    .filter({ has: page.getByText(name, { exact: true }) })
    .locator('[data-testid^="feature-select-"]')
    .dblclick();
  await expect(page.getByTestId(editor)).toBeVisible();
  await expect(page.getByTestId("later-features-hidden")).toHaveText(
    `Features after ${name} are hidden while you edit it.`,
  );
}

/** Save, and wait for the whole part to be back. */
async function save(page: Page, kind: string): Promise<void> {
  const submit = page.getByTestId(`${kind}-submit`);
  await expect(submit).toBeEnabled({ timeout: 30_000 });
  await submit.click();
  await expect(page.getByTestId(`${kind}-editor`)).toHaveCount(0);
  await solved(page);
  await expect(page.getByTestId("later-features-hidden")).toHaveCount(0);
}

/** One mark, by where its face or edge is centred. */
const mark = (page: Page, prefix: string, at: string) =>
  page.locator(`[data-testid^="${prefix}"][aria-label*="centered at ${at}"]`);

/** A mark may sit under a panel at this camera: its own click is the pick. */
async function pick(page: Page, prefix: string, at: string): Promise<void> {
  const target = mark(page, prefix, at);
  await expect(target).toHaveCount(1, { timeout: 30_000 });
  await target.dispatchEvent("click");
}

async function stored(
  page: Page,
  { partId, auth }: Seeded,
  name: string,
): Promise<string> {
  const got = await page.request.get(`/api/v1/parts/${partId}/features`, {
    headers: auth,
  });
  const tree = (await got.json()) as {
    features: { name: string; feature: { params: unknown } }[];
  };
  const found = tree.features.find((f) => f.name === name);
  return JSON.stringify(found?.feature.params);
}

async function volume(page: Page, { partId, auth }: Seeded): Promise<number> {
  const got = await page.request.post(`/api/v1/parts/${partId}/evaluate`, {
    headers: auth,
  });
  const body = (await got.json()) as { properties: { volume: number } };
  return body.properties.volume;
}

const hole = (plateId: string): Params => ({
  face: bottomOf(plateId),
  position: v(60, 30, 0),
  diameter_mm: 5,
  depth: { kind: "through_all" },
});

test("fillet: opened again and again, the edges are the shown body's", async ({
  page,
}) => {
  const part = await open(page, async (add) => {
    const id = await plate(add);
    await add("Fillet1", "fillet", {
      radius_mm: 2,
      edges: {
        kind: "edges",
        refs: [edge(id, v(80, 0, 10), v(80, 60, 10))],
      },
    });
    await boss(add);
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  const front = mark(page, "edge-pick-", "40, 0, 10 ");
  await edit(page, "Fillet1", "fillet-editor");
  await expect(front).toHaveCount(1, { timeout: 60_000 });
  for (let round = 0; round < 3; round += 1) {
    await page.getByTestId("fillet-cancel").click();
    await expect(page.getByTestId("fillet-editor")).toHaveCount(0);
    await waitForFrames(page, 4);
    await edit(page, "Fillet1", "fillet-editor");
    await expect(front).toHaveCount(1, { timeout: 60_000 });
  }
  await page.getByTestId("fillet-pick-clear").click();
  await front.dispatchEvent("click");
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await save(page, "fillet");
  expect(await stored(page, part, "Fillet1")).toContain('"length_mm":80');
});

test("chamfer: an edge the boss later stands on", async ({ page }) => {
  const part = await open(page, async (add) => {
    const id = await plate(add);
    await add("Chamfer1", "chamfer", {
      distance_mm: 2,
      edges: {
        kind: "edges",
        refs: [edge(id, v(80, 0, 10), v(80, 60, 10))],
      },
    });
    await boss(add);
  });
  await edit(page, "Chamfer1", "chamfer-editor");
  await page.getByTestId("chamfer-pick-clear").click();
  const front = mark(page, "edge-pick-", "40, 0, 10 ");
  await expect(front).toHaveCount(1, { timeout: 30_000 });
  await expectSeatsSettled(page, "before the pick");
  await front.click();
  await save(page, "chamfer");
  // 2 mm² of triangle along the 40 mm the boss does not fill back in.
  expect(await volume(page, part)).toBeCloseTo(84_000 - 2 * 40, 3);
});

test("shell: opened at the plate's whole top", async ({ page }) => {
  const part = await open(page, async (add) => {
    const id = await plate(add);
    await add("Shell1", "shell", {
      thickness_mm: 2,
      faces: { kind: "faces", refs: [bottomOf(id)] },
    });
    await boss(add);
  });
  await edit(page, "Shell1", "shell-editor");
  await expect(page.locator('[data-testid^="shell-face-"]')).toHaveCount(6, {
    timeout: 30_000,
  });
  await page.getByTestId("shell-pick-clear").click();
  await pick(page, "shell-face-", "40, 30, 10");
  await save(page, "shell");
  // The boss, and the open tray's right half: 40x60x10 less 38x56x8.
  expect(await volume(page, part)).toBeCloseTo(60_000 + 24_000 - 17_024, 3);
});

test("draft: a side the boss later grows", async ({ page }) => {
  const part = await open(page, async (add) => {
    const id = await plate(add);
    await add("Draft1", "draft", {
      angle_deg: 5,
      neutral_plane: { kind: "datum", base: "XY", offset_mm: 0, flip: false },
      faces: {
        kind: "faces",
        refs: [face(id, v(80, 30, 5), v(1, 0, 0), 600)],
      },
    });
    await boss(add);
  });
  await edit(page, "Draft1", "draft-editor");
  await expect(page.locator('[data-testid^="draft-face-"]')).toHaveCount(6, {
    timeout: 30_000,
  });
  await page.getByTestId("draft-pick-clear").click();
  await pick(page, "draft-face-", "40, 0, 5");
  await save(page, "draft");
  // The wedge off the front, along the 40 mm clear of the boss.
  const wedge = ((10 * 10 * Math.tan((5 * Math.PI) / 180)) / 2) * 40;
  expect(await volume(page, part)).toBeCloseTo(84_000 - wedge, 3);
});

test("extrude To Face and a plane on a face: the plate's own top", async ({
  page,
}) => {
  const part = await open(page, async (add) => {
    const id = await plate(add);
    const high = await add("High", "datum", {
      base: "XY",
      offset_mm: 40,
      flip: false,
    });
    const pin = await add("Pin sketch", "sketch", circles([[60, 30, 3]], high));
    await add(
      "Pin",
      "extrude",
      extrude(pin, 1, {
        extent: "to_face",
        to_face: bottomOf(id),
      }),
    );
    await add("Seat", "datum", {
      kind: "on_face",
      face: bottomOf(id),
      offset_mm: 0,
    });
    await boss(add);
  });
  await edit(page, "Pin", "extrude-editor");
  await page.getByTestId("extrude-to-face-pick").click();
  await pick(page, "plane-pick-face-", "40, 30, 10");
  await save(page, "extrude");
  expect(await stored(page, part, "Pin")).toMatch(/"z":10\}/);
  expect(await volume(page, part)).toBeCloseTo(84_000 + Math.PI * 9 * 30, 3);

  await edit(page, "Seat", "datum-editor");
  await page.getByTestId("datum-on-face-pick").click();
  // The pin stands on the top by now: the ring around it, not the boss's part.
  const nodes = page.locator('[data-testid^="plane-pick-face-"]');
  await expect(nodes.first()).toBeAttached({ timeout: 30_000 });
  const labels = await nodes.evaluateAll((all) =>
    all.map((n) => n.getAttribute("aria-label") ?? ""),
  );
  expect(labels.some((l) => / 25(\D|$)/.test(l))).toBe(false);
  const ring = labels.findIndex((l) => /centered at 39\.\d+, 30, 10/.test(l));
  expect(ring, labels.join("; ")).toBeGreaterThanOrEqual(0);
  await nodes.nth(ring).dispatchEvent("click");
  await expect(page.getByTestId("datum-on-face")).toContainText("10");
  await save(page, "datum");
  expect(await stored(page, part, "Seat")).toMatch(/"z":10/);
});

test("pattern: an axis picked on a bore", async ({ page }) => {
  const part = await open(page, async (add) => {
    await plate(add);
    const cut = { operation: "cut", extent: "through_all_both" };
    const bore = await add("Bore sketch", "sketch", circles([[60, 30, 5]]));
    await add("Bore", "extrude", extrude(bore, 10, cut));
    const pin = await add("Pin sketch", "sketch", circles([[72, 30, 2]]));
    const pins = await add("Pin hole", "extrude", extrude(pin, 10, cut));
    await add("Ring", "pattern", {
      pattern: {
        kind: "circular",
        axis_point: v(60, 30, 0),
        axis_direction: v(0, 0, 1),
        angle_deg: 360,
        count: 4,
      },
      scope: { kind: "features", features: [ref(pins)] },
    });
    await boss(add);
  });
  const ring = 84_000 - Math.PI * 25 * 10 - 4 * Math.PI * 4 * 10;
  expect(await volume(page, part)).toBeCloseTo(ring, 3);
  await edit(page, "Ring", "pattern-editor");
  await page.getByTestId("pattern-axis-pick-button").click();
  // The bore and the one seed hole: the ring itself is not there yet.
  const axes = page.locator('[data-testid^="pattern-axis-face-"]');
  await expect(axes).toHaveCount(2, { timeout: 30_000 });
  await axes.and(page.locator('[aria-label*="Ø10 "]')).dispatchEvent("click");
  await expect(page.getByTestId("pattern-axis-chip")).toHaveText(
    "Ø10 cylindrical face",
  );
  await save(page, "pattern");
  expect(await stored(page, part, "Ring")).toContain('"axis_ref"');
  expect(await volume(page, part)).toBeCloseTo(ring, 3);
});

test("edge flange: the sheet before the other flange", async ({ page }) => {
  const flange = (at: ReturnType<typeof edge>) => ({
    edge: at,
    flange_length_mm: 15,
    bend_angle_deg: 90,
  });
  const part = await open(page, async (add) => {
    const id = await add("Sheet", "sheet_metal_base_flange", {
      profile: ref(
        await add("Sheet sketch", "sketch", rectangleSketch(0, 0, 80, 60)),
      ),
      thickness_mm: 2,
      bend_radius_mm: 3,
    });
    await add(
      "Flange1",
      "sheet_metal_edge_flange",
      flange(edge(id, v(80, 0, 2), v(80, 60, 2))),
    );
    await add(
      "Flange2",
      "sheet_metal_edge_flange",
      flange(edge(id, v(0, 0, 2), v(0, 60, 2))),
    );
  });
  const before = await volume(page, part);
  await edit(page, "Flange1", "edge-flange-editor");
  await expect(page.locator('[data-testid^="edge-pick-"]')).toHaveCount(12, {
    timeout: 30_000,
  });
  await page.getByTestId("edge-flange-pick-clear").click();
  await pick(page, "edge-pick-", "40, 0, 2 ");
  await save(page, "edge-flange");
  expect(await stored(page, part, "Flange1")).toContain('"length_mm":80');
  // The same flange on an 80 mm edge instead of a 60 mm one.
  expect(await volume(page, part)).toBeGreaterThan(before + 100);
});

test("a sketch in the middle projects the edges it was drawn on", async ({
  page,
}) => {
  const part = await open(page, async (add) => {
    await plate(add);
    await add("Layout", "sketch", circles([[60, 30, 4]]));
    await boss(add);
  });
  await page
    .getByTestId("feature-row")
    .filter({ hasText: "Layout" })
    .click({ button: "right" });
  await page.getByTestId("tree-ctx-edit").click();
  await expect(page.getByTestId("sketch-strip")).toBeVisible();
  await expect(page.getByTestId("later-features-hidden")).toBeVisible();
  await page.keyboard.press("p");
  const edges = page.locator('[data-testid^="edge-pick-"]');
  await expect(edges.first()).toBeAttached({ timeout: 30_000 });
  // Nothing of the boss: no edge above the plate.
  const labels = await edges.evaluateAll((all) =>
    all.map((n) => n.getAttribute("aria-label") ?? ""),
  );
  expect(labels.filter((l) => /, (17\.5|25) /.test(l))).toEqual([]);
  await pick(page, "edge-pick-", "40, 0, 10 ");
  await expect(page.getByTestId("project-count")).toHaveText("1 projected");
  await page.keyboard.press("Escape");
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0, {
    timeout: 30_000,
  });
  await solved(page);
  expect(await stored(page, part, "Layout")).toContain('"length_mm":80');
});

test("a section stays on, and takes a face of the body shown", async ({
  page,
}) => {
  await open(page, async (add) => {
    await add("Hole1", "hole", hole(await plate(add)));
    await boss(add);
  });
  await page.getByTestId("inspect-more").click();
  await page.getByTestId("section-tool").click();
  await expect(page.getByTestId("section-panel")).toBeVisible();
  await page.getByTestId("section-plane-XZ").click();
  await edit(page, "Hole1", "hole-editor");
  await expect(page.getByTestId("section-panel")).toBeVisible();
  await page.getByTestId("section-pick-face").click();
  await pick(page, "plane-pick-face-", "40, 30, 10");
  await expect(page.getByTestId("section-face-label")).toBeVisible();
  // The hole's own pick is not taken by it.
  await expect(page.getByTestId("hole-face")).toContainText("40, 30, 0");
  await page.getByTestId("hole-cancel").click();
  await expect(page.getByTestId("later-features-hidden")).toHaveCount(0);
  await expect(page.getByTestId("section-panel")).toBeVisible();
});

test("hiding a body during an edit hides that body", async ({ page }) => {
  // Before the Combine there are three bodies, after it two: the post is
  // second in the list and third in the mesh the edit draws.
  await open(page, async (add) => {
    const id = await plate(add);
    const block = await add(
      "Block",
      "extrude",
      extrude(
        await add("Block sketch", "sketch", rectangleSketch(60, 10, 40, 40)),
        20,
        { merge: false },
      ),
    );
    await add(
      "Post",
      "extrude",
      extrude(await add("Post sketch", "sketch", circles([[150, 30, 8]])), 30, {
        merge: false,
      }),
    );
    await add("Hole1", "hole", hole(id));
    await add("Combine1", "boolean", {
      operation: "union",
      target: ref(id),
      tool: ref(block),
      allow_disjoint: false,
    });
  });
  await expect(page.getByTestId("body-row")).toHaveCount(2);
  const viewport = page.getByTestId("viewport");
  await edit(page, "Hole1", "hole-editor");
  await waitForFrames(page, 6);
  await page
    .getByTestId("body-row")
    .filter({ hasText: /Post|Body 2/ })
    .locator('[data-testid^="body-visibility-"]')
    .click();
  // A cylinder has three faces; the block it was mistaken for has six.
  await expect(viewport).toHaveAttribute("data-hidden-faces", "3", {
    timeout: 20_000,
  });
  await page.getByTestId("hole-cancel").click();
  await expect(page.getByTestId("later-features-hidden")).toHaveCount(0);
  await expect(viewport).toHaveAttribute("data-hidden-faces", "3");
});

test("the body before a feature wears its own face colours", async ({
  page,
}) => {
  await open(page, async (add) => {
    await add("Hole1", "hole", hole(await plate(add)));
    await boss(add);
  });
  await page.getByTestId("modify-more").click();
  await page.getByTestId("appearance-tool").click();
  await page.getByTestId("appearance-scope-faces").click();
  // The boss's top is the highest face and is not in the earlier body.
  await pick(page, "appearance-face-", "20, 30, 25");
  await page.getByTestId("appearance-swatch-c2552e").click();
  await expect
    .poll(() => reds(page), { timeout: 20_000 })
    .toBeGreaterThan(2000);
  await page.getByTestId("appearance-close").click();
  await edit(page, "Hole1", "hole-editor");
  await expect.poll(() => reds(page), { timeout: 20_000 }).toBeLessThan(400);
  await page.getByTestId("hole-cancel").click();
  await expect
    .poll(() => reds(page), { timeout: 20_000 })
    .toBeGreaterThan(2000);

  // A colour on the plate's own side is there in both.
  await page.getByTestId("modify-more").click();
  await page.getByTestId("appearance-tool").click();
  await page.getByTestId("appearance-scope-faces").click();
  await pick(page, "appearance-face-", "80, 30, 5");
  await page.getByTestId("appearance-swatch-c2552e").click();
  await page.getByTestId("appearance-close").click();
  await edit(page, "Hole1", "hole-editor");
  await waitForFrames(page, 6);
  await expect
    .poll(() => reds(page), { timeout: 20_000 })
    .toBeGreaterThan(2000);
});

/** Canvas pixels that lean red. */
async function reds(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(
      '[data-testid="viewport"] canvas',
    );
    const probe = document.createElement("canvas");
    probe.width = canvas?.width ?? 1;
    probe.height = canvas?.height ?? 1;
    const ctx = probe.getContext("2d");
    if (!ctx || !canvas) return 0;
    ctx.drawImage(canvas, 0, 0);
    const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
    let red = 0;
    for (let i = 0; i < data.length; i += 4)
      if ((data[i] ?? 0) - (data[i + 2] ?? 0) > 80) red += 1;
    return red;
  });
}
