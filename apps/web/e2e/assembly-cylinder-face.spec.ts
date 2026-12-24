import { mkdirSync } from "node:fs";

import { waitForSolved } from "./assemblyFlow";
import { expect, type Page, test } from "./fixtures";
import { gap, readJoint } from "./jointFlow";
import { SCREENSHOT_DIR, seedSession } from "./support";

/**
 * ASM-CYL-FACE-ORIGIN — a shaft goes in a bore by clicking the two faces: the
 * A2 vice's lead screw (journal, M12 thread, head) and its end block with the
 * M12 tapped hole.
 *
 *  1. Joint (J), with a real pointer: hovering the hole's wall lights the hole
 *     and offers its axis at the end nearest the cursor; a click takes it. Then
 *     the thread, near the head. OK seats the screw on the block.
 *  2. The hole and the thread go to M14 and the thread gets longer: the joint
 *     still holds, at the thread's new end.
 *  3. Concentric takes the thread's face and the hole's rim, one of each.
 *
 * WebGL is invisible to the DOM, so what the pointer addresses is read off the
 * viewport's `data-joint-pick-hover` / `data-mate-pick-hover` QA stamps.
 */
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

const SHOTS = `${SCREENSHOT_DIR}/asm-cyl-face-origin`;
const BLOCK_TOP = 15;
const JOURNAL = 10;

type Auth = Record<string, string>;
interface Stored {
  id: string;
  version: number;
}

const loop = (points: [number, number][]) =>
  points.map(([x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length] as [number, number];
    return {
      id: `e${i + 1}`,
      kind: "line",
      start: { x, y },
      end: { x: nx, y: ny },
      construction: false,
    };
  });

const sketch = (plane: string, points: [number, number][]) => ({
  type: "sketch",
  version: 1,
  params: {
    plane: { kind: "datum_plane", plane },
    entities: loop(points),
    constraints: [],
  },
});

/** Journal r5 x 10, the thread, head r10 x 15: turned about Z. */
const screwProfile = (thread: number, length: number) => {
  const r = thread / 2;
  const top = JOURNAL + length;
  return sketch("XZ", [
    [0, 0],
    [5, 0],
    [5, JOURNAL],
    [r, JOURNAL],
    [r, top],
    [10, top],
    [10, top + 15],
    [0, top + 15],
  ]);
};

/** A tapped through hole at (30, 12.5), from the block's top face. */
const tappedHole = (extrudeId: string, thread: 12 | 14) => ({
  type: "hole",
  version: 1,
  params: {
    face: {
      kind: "subshape",
      feature_id: extrudeId,
      subshape_type: "face",
      selector: {
        selector_version: 1,
        signature: {
          normal: { x: 0, y: 0, z: 1 },
          centroid: { x: 30, y: 12.5, z: BLOCK_TOP },
          area_mm2: 1500,
        },
      },
    },
    position: { x: 30, y: 12.5, z: BLOCK_TOP },
    diameter_mm: thread === 12 ? 10.2 : 12,
    depth: { kind: "through_all" },
    thread: {
      standard: "iso_metric",
      nominal_diameter_mm: thread,
      pitch_mm: thread === 12 ? 1.75 : 2,
    },
  },
});

async function send(
  page: Page,
  method: "post" | "patch",
  url: string,
  data: object,
  headers: Auth,
): Promise<Record<string, unknown>> {
  const response = await page.request[method](`/api/v1${url}`, {
    data,
    headers,
  });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as Record<string, unknown>;
}

async function addFeature(
  page: Page,
  auth: Auth,
  part: Stored,
  name: string,
  feature: object,
): Promise<string> {
  const body = await send(
    page,
    "post",
    `/parts/${part.id}/features`,
    { name, feature, expected_tree_version: part.version },
    auth,
  );
  part.version = body["tree_version"] as number;
  return (body["feature"] as { id: string }).id;
}

/** The block and the screw side by side in an open assembly. */
async function openVice(page: Page) {
  const { token } = await seedSession(page);
  const auth = { Authorization: `Bearer ${token}` };
  const part = async (name: string): Promise<Stored> => ({
    id: (await send(page, "post", "/parts", { name }, auth))["id"] as string,
    version: 0,
  });

  const block = await part("End block");
  const outline = await addFeature(
    page,
    auth,
    block,
    "Sketch1",
    sketch("XY", [
      [0, 0],
      [60, 0],
      [60, 25],
      [0, 25],
    ]),
  );
  const extrudeId = await addFeature(page, auth, block, "Extrude1", {
    type: "extrude",
    version: 1,
    params: {
      profile: { kind: "feature", feature_id: outline },
      distance_mm: BLOCK_TOP,
      operation: "add",
      direction: "normal",
    },
  });
  const holeId = await addFeature(
    page,
    auth,
    block,
    "Hole1",
    tappedHole(extrudeId, 12),
  );

  const screw = await part("Lead screw");
  const profileId = await addFeature(
    page,
    auth,
    screw,
    "Sketch1",
    screwProfile(12, 40),
  );
  await addFeature(page, auth, screw, "Revolve1", {
    type: "revolve",
    version: 1,
    params: {
      profile: { kind: "feature", feature_id: profileId },
      axis: { kind: "sketch_line", entity: "e8" },
      angle_deg: 360,
      operation: "add",
    },
  });

  const assembly = await send(
    page,
    "post",
    "/assemblies",
    { name: "Vice" },
    auth,
  );
  const assemblyId = assembly["id"] as string;
  let version = 0;
  const place = async (ref: string, name: string, x: number) => {
    const body = await send(
      page,
      "post",
      `/assemblies/${assemblyId}/instances`,
      {
        expected_version: version,
        ref_document_id: ref,
        ref_document_kind: "part",
        name,
        grounded: x === 0,
        placement: {
          position: { x, y: x === 0 ? 0 : 12.5, z: 0 },
          orientation: { x: 0, y: 0, z: 0, w: 1 },
        },
      },
      auth,
    );
    version = body["doc_version"] as number;
    return (body["instance"] as { id: string }).id;
  };
  const idBlock = await place(block.id, "End block <1>", 0);
  const idScrew = await place(screw.id, "Lead screw <1>", 90);
  await page.goto(`/assemblies/${assemblyId}`);
  await waitForSolved(page);

  /** M14 throughout, and a thread 10 mm longer. */
  const resize = async () => {
    await send(
      page,
      "patch",
      `/parts/${block.id}/features/${holeId}`,
      {
        feature: tappedHole(extrudeId, 14),
        expected_tree_version: block.version,
      },
      auth,
    );
    await send(
      page,
      "patch",
      `/parts/${screw.id}/features/${profileId}`,
      {
        feature: screwProfile(14, 50),
        expected_tree_version: screw.version,
      },
      auth,
    );
  };
  return { idBlock, idScrew, resize };
}

/**
 * Move the real pointer around a pick mark until the viewport's stamp reads
 * `wanted`, and leave it there. The mark itself is a DOM node above the canvas,
 * so its own pixels are skipped.
 */
async function hoverUntil(
  page: Page,
  mark: string,
  stamp: "data-joint-pick-hover" | "data-mate-pick-hover",
  wanted: RegExp,
): Promise<{ x: number; y: number }> {
  const node = page.locator(mark).first();
  await expect(node).toHaveCount(1, { timeout: 20_000 });
  const box = await node.boundingBox();
  if (box === null) throw new Error(`no box for ${mark}`);
  const viewport = page.getByTestId("viewport");
  const seen = new Set<string>();
  for (let radius = 14; radius <= 60; radius += 4) {
    for (let turn = 0; turn < 24; turn += 1) {
      const angle = (turn / 24) * 2 * Math.PI;
      const point = {
        x: box.x + box.width / 2 + radius * Math.cos(angle),
        y: box.y + box.height / 2 + radius * Math.sin(angle),
      };
      await page.mouse.move(point.x, point.y);
      await page.waitForTimeout(40);
      const got = (await viewport.getAttribute(stamp)) ?? "none";
      seen.add(got);
      if (!wanted.test(got)) continue;
      // Hold: the stamp follows a move by a frame.
      await page.waitForTimeout(200);
      if (wanted.test((await viewport.getAttribute(stamp)) ?? "")) return point;
    }
  }
  throw new Error(`never hovered ${wanted}; saw ${[...seen].join(" ")}`);
}

const cylinder = (tool: string, id: string, name: string) =>
  `[data-testid^="${tool}-${id}-"][aria-label^="${name}"]`;

test.describe("assembly picks on cylindrical faces", () => {
  test("a joint seats the lead screw in its tapped hole by their faces, and holds through M14", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    mkdirSync(SHOTS, { recursive: true });
    const { idBlock, idScrew, resize } = await openVice(page);

    await page.keyboard.press("j");
    await expect(page.getByTestId("mate-hud")).toContainText("bore or shaft");
    // The hole's wall, near its top: the axis' top end is the one on offer.
    const bore = await hoverUntil(
      page,
      `[data-testid^="joint-origin-${idBlock}-circle-"][aria-label$="at 30, 12.5, 15 millimetres"]`,
      "data-joint-pick-hover",
      new RegExp(`^${idBlock}:cylinder-\\d+-end$`),
    );
    await expect(
      page.locator(
        `[data-testid^="joint-origin-${idBlock}-cylinder-"][data-lit="true"]`,
      ),
    ).toHaveAttribute(
      "aria-label",
      "Bore Ø10.2 axis end at 30, 12.5, 15 millimetres",
    );
    await page.screenshot({ path: `${SHOTS}/hover-bore.png` });
    await page.mouse.click(bore.x, bore.y);
    await expect(page.getByTestId("mate-hud")).toContainText("origin B");

    // The thread's own wall, near the head.
    const thread = await hoverUntil(
      page,
      cylinder("joint-origin", idScrew, "Shaft Ø12 axis midpoint"),
      "data-joint-pick-hover",
      new RegExp(`^${idScrew}:cylinder-\\d+-end$`),
    );
    await page.mouse.click(thread.x, thread.y);
    await expect(page.getByTestId("joint-dialog")).toBeVisible();
    for (const side of ["A", "B"]) {
      await expect(page.getByTestId(`joint-origin-${side}`)).toContainText(
        "Cylinder axis",
      );
    }
    await page.getByTestId("joint-motion-revolute").click();
    await page.getByTestId("joint-ok").click();
    await expect(page.getByTestId("joint-dialog")).toBeHidden({
      timeout: 30_000,
    });
    await expect(page.getByTestId("mate-row")).toHaveCount(1);

    const seated = await readJoint(page);
    expect(gap(seated.originA, [30, 12.5, BLOCK_TOP])).toBeLessThan(1e-6);
    expect(gap(seated.originB, seated.originA)).toBeLessThan(1e-6);
    expect(gap(seated.axis, [0, 0, 1])).toBeLessThan(1e-9);
    await expect(page.getByTestId("assembly-dof")).toHaveText(/1$/);
    const balloon = page.getByTestId(`assembly-balloon-${idScrew}`);
    // Scene y is kernel z: the head's underside is on the block's top face.
    await expect(balloon).toHaveAttribute("data-solved-y", /^-35(\.0+)?$/);
    await page.keyboard.press("Escape");
    await page.mouse.move(5, 5);
    await page.screenshot({ path: `${SHOTS}/lead-screw-jointed.png` });

    // ——— the diameter (both parts) and the length change ————————————————
    await resize();
    await page.reload();
    // The solved pose, not the row's `data-joint-origin-*`: those read the
    // stored pick, which a length edit leaves behind.
    await waitForSolved(page);
    await expect(balloon).toHaveAttribute("data-solved-y", /^-45(\.0+)?$/);
    await expect(page.getByTestId("assembly-dof")).toHaveText(/1$/);
  });

  test("Concentric takes a shaft's face and a hole's rim", async ({ page }) => {
    test.setTimeout(300_000);
    const { idBlock, idScrew } = await openVice(page);
    await page.keyboard.press("n");
    await expect(page.getByTestId("mate-hud")).toContainText("bore, shaft");

    const thread = await hoverUntil(
      page,
      cylinder("mate-cylinder", idScrew, "Shaft Ø12"),
      "data-mate-pick-hover",
      new RegExp(`^${idScrew}:face-\\d+$`),
    );
    await page.mouse.click(thread.x, thread.y);
    await expect(page.getByTestId("mate-hud")).toContainText("OTHER part");
    // The rim keeps its band; the wall below it is the face.
    await page
      .locator(`[data-testid^="mate-axis-${idBlock}-"]`)
      .first()
      .dispatchEvent("click");
    await expect(page.getByTestId("mate-row")).toHaveCount(1, {
      timeout: 30_000,
    });
    await waitForSolved(page);
    const balloon = page.getByTestId(`assembly-balloon-${idScrew}`);
    const at = async (axis: "x" | "z") =>
      Number(await balloon.getAttribute(`data-solved-${axis}`));
    expect(await at("x")).toBeCloseTo(30, 4);
    expect(await at("z")).toBeCloseTo(-12.5, 4);
    await expect(page.getByTestId("assembly-dof")).toHaveText(/2$/);
  });
});
