import { fileURLToPath } from "node:url";

import { expect, test, type Page } from "./fixtures";

import {
  createPartViaApi,
  distinctCanvasColors,
  SCREENSHOT_DIR,
  seedSession,
} from "./support";

/**
 * Imported-STEP REMIX — the interop dogfooding leg (BACKLOG "Model-a-REAL-part
 * dogfooding gate", pass #3). You import a body you did NOT author, then pick
 * its faces to add features; both halves lean on machinery that unit tests do
 * not reach end to end.
 *
 * What this pins that `feature-selection.spec.ts` does not: EXACT face counts.
 * That spec asserts only `0 < lit < total` and `litA !== litB`, which a
 * one-face attribution slip satisfies. Here every count is a closed-form
 * topology number for the part on screen, so a slip is a failure:
 *
 *   vendor plate as imported          17 faces (back + top + 4 perimeter + 4
 *                                     corner chamfers + boss top + 4 hole walls
 *                                     + bore + boss OD)
 *   after a 5th Ø3 through hole       18 faces; the hole owns exactly 1 of them
 *                                     (its bore wall — the one SURFACE it made)
 *   the import then owns the other    17
 *
 * The 5th hole's wall is geometrically IDENTICAL to the four the vendor drilled
 * — same diameter, same depth, same 75.398 mm² area — and differs only in
 * centroid, so a provenance fingerprint that discriminated by area alone would
 * light 5 walls here instead of 1. (Counts updated for `dafc62a`, QA3-3: a
 * feature owns the faces whose surface it MADE, not the ones it merely re-cut,
 * so the bore no longer lights the vendor's whole top and back.)
 *
 * BOTH glTF encodings are exercised deliberately (PERF-4b): the imported plate
 * is triangle-DENSE (~181 tris/face) so it stays one primitive per B-rep face,
 * while the chamfered plate in the second test is all-planar (~3 tris/face) so
 * it FUSES into a handful of primitives with the per-face partition in
 * `extras.LOFT_face_triangles`. `data-total-faces` is read from the parsed mesh,
 * so asserting it against the kernel's face count proves the decode recovers the
 * same partition either way — the silent-wrong-answer risk of the fusion.
 *
 * Fixture: `fixtures/nema17-front-plate.step`, a NEMA 17 stepper front plate
 * (42.3 mm square, 5 mm corner chamfers, 8 mm thick, Ø22×2 pilot boss, Ø5.2
 * shaft bore, 4× Ø3 on a 31 mm square). Volume closed-form:
 * 13 914.32 + 102.4π = 14 236.0191 mm³.
 */

const STEP_FIXTURE = fileURLToPath(
  new URL("./fixtures/nema17-front-plate.step", import.meta.url),
);

async function expectRenderedBody(page: Page): Promise<void> {
  await expect
    .poll(() => distinctCanvasColors(page), { timeout: 20_000 })
    .toBeGreaterThan(24);
}

/**
 * A cheap fingerprint of what the viewport is actually DRAWING. The camera hook
 * (`data-camera-pos`) is stamped only on a programmatic view settle — never on a
 * user orbit — so "the view moved" has to be read off the raster.
 */
async function canvasFingerprint(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(
      '[data-testid="viewport"] canvas',
    );
    if (canvas === null) return 0;
    const probe = document.createElement("canvas");
    probe.width = canvas.width;
    probe.height = canvas.height;
    const context = probe.getContext("2d");
    if (context === null) return 0;
    context.drawImage(canvas, 0, 0);
    const { data } = context.getImageData(0, 0, probe.width, probe.height);
    let hash = 2166136261;
    for (let i = 0; i < data.length; i += 397) {
      hash = Math.imul(hash ^ (data[i] ?? 0), 16777619);
    }
    return hash >>> 0;
  });
}

/** The viewport's mesh-derived face census (QA hooks stamped by `Viewport`). */
async function faceCensus(
  page: Page,
): Promise<{ lit: number; total: number; highlight: string | null }> {
  const viewport = page.getByTestId("viewport");
  return {
    lit: Number(await viewport.getAttribute("data-selected-faces")),
    total: Number(await viewport.getAttribute("data-total-faces")),
    highlight: await viewport.getAttribute("data-body-highlight"),
  };
}

/**
 * Pick the planar face whose accessible name reports the lowest z — the plate's
 * BACK face — the way a user reaches a face that is BEHIND the body.
 *
 * From the default view the back face faces away from the camera. Board #76
 * made its mark say so: `data-buried="true"`, drawn as a dashed hidden line,
 * no pointer, still on the tab route. Before that, this helper clicked the
 * mark with the mouse and it worked only because the mark was drawn live over
 * the FRONT face, answering for a face the user could not see. So the helper
 * now (a) waits out the face-seat pass by its own stamp, (b) asserts the back
 * face really is buried in this view — the property that changed — and (c)
 * reaches it by the route that still exists: keyboard focus and Enter.
 */
async function pickLowestFaceByKeyboard(page: Page): Promise<void> {
  const nodes = page.locator('[data-testid^="plane-pick-face-"]');
  await expect(nodes.first()).toBeAttached({ timeout: 20_000 });
  await expect(page.getByTestId("viewport")).toHaveAttribute(
    "data-face-mark-seats",
    "settled",
    { timeout: 90_000 },
  );
  const count = await nodes.count();
  let bestZ = Number.POSITIVE_INFINITY;
  let bestIndex = -1;
  for (let i = 0; i < count; i += 1) {
    const label = (await nodes.nth(i).getAttribute("aria-label")) ?? "";
    const nums = label.match(/-?\d+(?:\.\d+)?/g) ?? [];
    const z = Number.parseFloat(nums[nums.length - 1] as string);
    if (Number.isFinite(z) && z < bestZ) {
      bestZ = z;
      bestIndex = i;
    }
  }
  expect(bestIndex, "a face mark names its centroid").toBeGreaterThan(-1);
  const back = nodes.nth(bestIndex);
  await expect(
    back,
    "the back face faces away from the camera, and its mark must say so",
  ).toHaveAttribute("data-buried", "true");
  await back.focus();
  await expect(back).toBeFocused();
  await page.keyboard.press("Enter");
}

/**
 * Import the vendor plate and open the Hole command on its BACK face (z = 0) —
 * the face whose area centroid is the Ø5.2 shaft bore, i.e. the placement QA3-1
 * measured as impossible before coordinates existed.
 */
async function openHoleOnBackFace(page: Page, partId: string): Promise<void> {
  await page.goto(`/parts/${partId}`);
  await page.getByTestId("import-step-input").setInputFiles(STEP_FIXTURE);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 60_000,
  });
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("new-hole")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("new-hole").click();
  await expect(page.getByTestId("hole-editor")).toBeVisible();
  await expect(page.getByTestId("hole-face-pick")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Only the plate's 11 PLANAR faces are pickable; the six cylinders are not.
  await expect(page.locator('[data-testid^="plane-pick-face-"]')).toHaveCount(
    11,
  );
  await pickLowestFaceByKeyboard(page);
  await expect(page.getByTestId("hole-face")).toBeVisible();
}

/** Append a feature through the real gateway, honouring the tree-version guard. */
async function addFeature(
  page: Page,
  token: string,
  partId: string,
  name: string,
  feature: unknown,
): Promise<string> {
  const headers = { Authorization: `Bearer ${token}` };
  const meta = await page.request.get(`/api/v1/parts/${partId}`, { headers });
  expect(meta.ok(), await meta.text()).toBe(true);
  const { tree_version: treeVersion } = (await meta.json()) as {
    tree_version: number;
  };
  const created = await page.request.post(`/api/v1/parts/${partId}/features`, {
    data: { name, feature, expected_tree_version: treeVersion },
    headers,
  });
  expect(created.status(), await created.text()).toBe(201);
  return ((await created.json()) as { feature: { id: string } }).feature.id;
}

/**
 * The `SubshapeRef` for the one planar face whose area satisfies *matches* —
 * built from the SAME `/overlay` signatures the UI's face pick echoes back, so
 * an API-authored feature anchors exactly as a clicked one would.
 */
interface FaceSignature {
  area_mm2: number;
  normal: { x: number; y: number; z: number };
  centroid: { x: number; y: number; z: number };
}

async function pickFace(
  page: Page,
  token: string,
  partId: string,
  matches: (signature: FaceSignature) => boolean,
): Promise<unknown> {
  const headers = { Authorization: `Bearer ${token}` };
  const treeResponse = await page.request.get(
    `/api/v1/parts/${partId}/features`,
    { headers },
  );
  expect(treeResponse.ok(), await treeResponse.text()).toBe(true);
  const tree = (await treeResponse.json()) as {
    tree_version: number;
    features: { id: string; feature: unknown }[];
  };
  const overlayResponse = await page.request.post("/api/v1/geometry/overlay", {
    data: {
      tree: {
        part_id: partId,
        tree_version: tree.tree_version,
        features: tree.features.map((row) => ({
          id: row.id,
          feature: row.feature,
        })),
      },
    },
    headers,
  });
  expect(overlayResponse.ok(), await overlayResponse.text()).toBe(true);
  const { faces } = (await overlayResponse.json()) as {
    faces: { feature_id: string | null; signature: FaceSignature | null }[];
  };
  const hits = faces.filter(
    (face) => face.signature !== null && matches(face.signature),
  );
  expect(hits, "exactly one planar face must match").toHaveLength(1);
  const face = hits[0] as {
    feature_id: string | null;
    signature: FaceSignature;
  };
  return {
    kind: "subshape",
    feature_id: face.feature_id,
    subshape_type: "face",
    selector: { selector_version: 1, signature: face.signature },
  };
}

/** The tree's current `mesh_glb_id`, straight from an evaluate. */
async function meshId(
  page: Page,
  token: string,
  partId: string,
): Promise<string> {
  const response = await page.request.post(`/api/v1/parts/${partId}/evaluate`, {
    data: {},
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return ((await response.json()) as { mesh_glb_id: string }).mesh_glb_id;
}

/** Does the part's current mesh carry the PERF-4b fused-face side table? */
async function meshEncoding(
  page: Page,
  token: string,
  partId: string,
): Promise<{ fused: boolean; primitives: number }> {
  const id = await meshId(page, token, partId);
  const response = await page.request.get(
    `/api/v1/geometry/meshes/${encodeURIComponent(id)}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  expect(response.ok(), await response.text()).toBe(true);
  const bytes = await response.body();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let json: string | null = null;
  while (offset < view.byteLength) {
    const length = view.getUint32(offset, true);
    const kind = view.getUint32(offset + 4, true);
    if (kind === 0x4e4f534a) {
      json = new TextDecoder().decode(
        new Uint8Array(bytes.buffer, bytes.byteOffset + offset + 8, length),
      );
    }
    offset += 8 + length;
  }
  expect(json).not.toBeNull();
  const document = JSON.parse(json as string) as {
    meshes: { primitives: { extras?: { LOFT_face_triangles?: number[] } }[] }[];
  };
  const primitives = document.meshes.flatMap((mesh) => mesh.primitives);
  return {
    fused: primitives.some(
      (primitive) => primitive.extras?.LOFT_face_triangles !== undefined,
    ),
    primitives: primitives.length,
  };
}

test.describe("imported-STEP remix", () => {
  test("import a vendor plate, remix it, and the face counts are exact", async ({
    page,
  }) => {
    const account = await seedSession(page);
    const part = await createPartViaApi(page, account.token, "NEMA 17 remix");
    await page.goto(`/parts/${part.id}`);
    await expect(page.getByTestId("import-step-button")).toBeEnabled();

    // ---- the vendor file lands -------------------------------------------
    await page.getByTestId("import-step-input").setInputFiles(STEP_FIXTURE);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 60_000,
    });
    await expect(page.getByTestId("prop-volume")).toContainText("14,236.02");
    await expect(page.getByTestId("prop-extents")).toContainText(
      "42.3 × 42.3 × 10",
    );
    await expectRenderedBody(page);

    // The mesh the viewport parsed has the kernel's 17 faces. This part is
    // triangle-dense, so `fuse_faces` must DECLINE and return OCCT's bytes.
    await expect
      .poll(async () => (await faceCensus(page)).total, { timeout: 30_000 })
      .toBe(17);
    expect(await meshEncoding(page, account.token, part.id)).toEqual({
      fused: false,
      primitives: 17,
    });

    // The import owns every face it brought: the whole-body state.
    await page.getByTestId("feature-select-0").click();
    await expect(page.getByTestId("viewport")).toHaveAttribute(
      "data-body-highlight",
      "selected",
      { timeout: 20_000 },
    );
    expect((await faceCensus(page)).lit).toBe(17);

    // ---- remix: a 5th mount hole on an IMPORTED face ---------------------
    // (Authored through the API so this test stays about ATTRIBUTION; the
    // sibling test drives the same placement through the UI's X/Y cells.)
    const back = await pickFace(
      page,
      account.token,
      part.id,
      (signature) => Math.abs(signature.area_mm2 - 1689.7785) < 0.01,
    );

    await addFeature(page, account.token, part.id, "5th mount hole", {
      type: "hole",
      version: 1,
      params: {
        face: back,
        position: { x: 15.5, y: 0, z: 0 },
        diameter_mm: 3,
        depth: { kind: "through_all" },
      },
    });
    await page.reload();
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 60_000,
    });

    // 14 236.0191 - π·1.5²·8 = 14 179.4704 mm³, and one new face.
    await expect(page.getByTestId("prop-volume")).toContainText("14,179.47");
    await expect
      .poll(async () => (await faceCensus(page)).total, { timeout: 30_000 })
      .toBe(18);

    // ---- THE attribution proof ------------------------------------------
    // One click selects. A double click edits, and an edit rolls the part back
    // to that feature, so its own faces are not on screen.
    await page.getByTestId("feature-select-1").click();
    await expect(page.getByTestId("viewport")).toHaveAttribute(
      "data-body-highlight",
      "feature",
      { timeout: 20_000 },
    );
    expect(await faceCensus(page)).toMatchObject({
      lit: 1,
      total: 18,
      highlight: "feature",
    });

    // ...and the import keeps the other 17, including all four vendor holes
    // AND the top and back planes the bore merely re-cut (`dafc62a`).
    await page.getByTestId("feature-select-0").click();
    await expect(page.getByTestId("viewport")).toHaveAttribute(
      "data-body-highlight",
      "feature",
      { timeout: 20_000 },
    );
    expect((await faceCensus(page)).lit).toBe(17);

    // ---- a reload agrees with all of it ---------------------------------
    await page.reload();
    await expect(page.getByTestId("prop-volume")).toContainText("14,179.47", {
      timeout: 60_000,
    });
    await expectRenderedBody(page);
    await page.getByTestId("feature-select-1").click();
    await expect(page.getByTestId("viewport")).toHaveAttribute(
      "data-body-highlight",
      "feature",
      { timeout: 20_000 },
    );
    expect((await faceCensus(page)).lit).toBe(1);
  });

  test("the FUSED encoding recovers the same face partition", async ({
    page,
  }) => {
    // An all-planar part: a 40×25×10 plate with a 16×10×4 pocket milled into
    // its top. ~3 triangles per face, so `fuse_faces` accepts it and the
    // viewport must rebuild the per-face partition from
    // `extras.LOFT_face_triangles` rather than from primitive boundaries.
    const account = await seedSession(page);
    const part = await createPartViaApi(page, account.token, "Fused census");
    const sketch = await addFeature(
      page,
      account.token,
      part.id,
      "plate profile",
      {
        type: "sketch",
        version: 1,
        params: {
          plane: { kind: "datum_plane", plane: "XY" },
          entities: [
            {
              id: "l1",
              kind: "line",
              start: { x: 0, y: 0 },
              end: { x: 40, y: 0 },
            },
            {
              id: "l2",
              kind: "line",
              start: { x: 40, y: 0 },
              end: { x: 40, y: 25 },
            },
            {
              id: "l3",
              kind: "line",
              start: { x: 40, y: 25 },
              end: { x: 0, y: 25 },
            },
            {
              id: "l4",
              kind: "line",
              start: { x: 0, y: 25 },
              end: { x: 0, y: 0 },
            },
          ],
          constraints: [],
        },
      },
    );
    await addFeature(page, account.token, part.id, "plate", {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketch },
        distance_mm: 10,
        operation: "add",
        direction: "normal",
      },
    });
    // Mill the pocket on the plate's TOP face, picked by its stage-1 signature
    // exactly as the UI's face pick does.
    const top = await pickFace(
      page,
      account.token,
      part.id,
      (signature) =>
        Math.abs(signature.area_mm2 - 1000) < 0.01 && signature.normal.z > 0,
    );
    const datum = await addFeature(page, account.token, part.id, "top datum", {
      type: "datum",
      version: 1,
      params: { kind: "on_face", face: top },
    });
    const pocketProfile = await addFeature(
      page,
      account.token,
      part.id,
      "pocket profile",
      {
        type: "sketch",
        version: 1,
        params: {
          plane: { kind: "feature", feature_id: datum },
          entities: [
            {
              id: "p1",
              kind: "line",
              start: { x: -8, y: -5 },
              end: { x: 8, y: -5 },
            },
            {
              id: "p2",
              kind: "line",
              start: { x: 8, y: -5 },
              end: { x: 8, y: 5 },
            },
            {
              id: "p3",
              kind: "line",
              start: { x: 8, y: 5 },
              end: { x: -8, y: 5 },
            },
            {
              id: "p4",
              kind: "line",
              start: { x: -8, y: 5 },
              end: { x: -8, y: -5 },
            },
          ],
          constraints: [],
        },
      },
    );
    await addFeature(page, account.token, part.id, "pocket", {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: pocketProfile },
        distance_mm: 4,
        operation: "cut",
        direction: "reverse",
      },
    });

    await page.goto(`/parts/${part.id}`);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 60_000,
    });
    await expectRenderedBody(page);
    // 40·25·10 - 16·10·4 = 9 360 mm³.
    await expect(page.getByTestId("prop-volume")).toContainText("9,360");

    // The payload really is the fused encoding — otherwise this test proves
    // nothing about the decode it exists to check.
    const encoded = await meshEncoding(page, account.token, part.id);
    expect(encoded.fused).toBe(true);
    expect(encoded.primitives).toBeLessThan(11);

    // 6 box faces + 4 pocket walls + the pocket floor = 11, and the parsed mesh
    // must report all eleven even though they arrive inside a few primitives.
    await expect
      .poll(async () => (await faceCensus(page)).total, { timeout: 30_000 })
      .toBe(11);

    // The pocket owns the 5 surfaces it MADE — its 4 walls + the floor; the
    // base extrude keeps the 4 sides, the bottom, AND the top it merely
    // re-cut = 6 (`dafc62a`: a feature owns the faces whose surface it made).
    await page.getByTestId("feature-select-4").click();
    await expect(page.getByTestId("viewport")).toHaveAttribute(
      "data-body-highlight",
      "feature",
      { timeout: 20_000 },
    );
    expect(await faceCensus(page)).toMatchObject({ lit: 5, total: 11 });

    await page.getByTestId("feature-select-1").click();
    await expect(page.getByTestId("viewport")).toHaveAttribute(
      "data-body-highlight",
      "feature",
      { timeout: 20_000 },
    );
    expect((await faceCensus(page)).lit).toBe(6);
  });

  test("the 5th mounting hole goes in by COORDINATE on a plate whose centre is a bore", async ({
    page,
  }) => {
    // This test replaces the QA3-1 gate that pinned the defect. Until
    // 2026-08-01 the Hole command offered exactly two placements — the face's
    // area centroid and its corner vertices — so on this plate, whose face
    // centre IS the Ø5.2 shaft bore, adding a fifth mounting hole was
    // IMPOSSIBLE through the UI. Every number below is closed-form for the
    // fixture, so a placement that lands anywhere else fails here.
    const account = await seedSession(page);
    const part = await createPartViaApi(page, account.token, "Hole by number");
    await openHoleOnBackFace(page, part.id);

    // The seed is unchanged — and now the editor says what is wrong with it
    // BEFORE the round trip, naming the bore the point fell into.
    await expect(page.getByTestId("hole-position")).toContainText(
      "Center of face",
    );
    const check = page.getByTestId("hole-position-check");
    await expect(check).toHaveAttribute("data-verdict", "opening", {
      timeout: 30_000,
    });
    await expect(check).toContainText("Ø5.2 mm");

    // WHERE the numbers are measured from, on screen: the part origin projected
    // onto this face, and the axis directions. The back face's outward normal
    // is -Z, so a right-handed frame runs Y the other way — and says so.
    await expect(page.getByTestId("hole-frame")).toContainText("0, 0, 0");
    await expect(page.getByTestId("hole-frame")).toContainText("X→+X");
    await expect(page.getByTestId("hole-frame")).toContainText("Y→-Y");

    // Concentric snapping: every circular edge in the face's plane is a pick —
    // the Ø5.2 bore and the four Ø3 mounting holes, and nothing from the
    // front face 8 mm away.
    await page.getByTestId("hole-point-pick").click();
    const circles = page.locator('[data-testid^="hole-point-circle-"]');
    await expect(circles).toHaveCount(5, { timeout: 30_000 });
    await circles.first().click();
    await expect(page.getByTestId("hole-position-x")).toHaveValue("0");
    await expect(page.getByTestId("hole-position-y")).toHaveValue("0");

    // Dial the bolt circle in from there. Per keystroke: "1" is still in the
    // bore's neighbourhood and off material, "15.5" is on the pitch circle.
    const x = page.getByTestId("hole-position-x");
    await x.click();
    await x.press("Control+a");
    await x.pressSequentially("1", { delay: 40 });
    await expect(check).toHaveAttribute("data-verdict", "opening");
    await x.pressSequentially("5.5", { delay: 40 });
    await expect(x).toHaveValue("15.5");
    await expect(check).toHaveAttribute("data-verdict", "material");
    await expect(check).toContainText("On solid material");

    const diameter = page.getByTestId("hole-diameter");
    await diameter.click();
    await diameter.press("Control+a");
    await diameter.pressSequentially("3", { delay: 40 });
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/hole-placement-after-1600.png`,
    });
    await page.getByTestId("hole-submit").click();

    // THE PROOF: it drilled, and it drilled exactly Ø3 x 8 of material out.
    // 14 236.0191 - π·1.5²·8 = 14 179.4704 mm³.
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 60_000,
    });
    await expect(page.getByTestId("feature-error-1")).toHaveCount(0);
    await expect(page.getByTestId("prop-volume")).toContainText("14,179.47", {
      timeout: 30_000,
    });
  });

  test("a coordinate off the body is called out as you type — and still fails HONESTLY", async ({
    page,
  }) => {
    // The typed `hole_off_body` is the AUTHORITY and stays reachable: the live
    // check warns, it never blocks the write, because a client-side refusal
    // would substitute a coplanarity approximation for the kernel's verdict —
    // and hide the one control that stops a bad hole shipping silently.
    const account = await seedSession(page);
    const part = await createPartViaApi(page, account.token, "Hole off body");
    await openHoleOnBackFace(page, part.id);

    const x = page.getByTestId("hole-position-x");
    const y = page.getByTestId("hole-position-y");
    const check = page.getByTestId("hole-position-check");

    // A half-typed coordinate reads as INCOMPLETE, not as a mistake: no error
    // on the cell, and the gated action names the missing piece.
    await x.click();
    await x.press("Control+a");
    await x.pressSequentially("-", { delay: 40 });
    await expect(x).not.toHaveAttribute("aria-invalid", "true");
    const submit = page.getByTestId("hole-submit");
    await expect(submit).toHaveAttribute("aria-disabled", "true");
    await expect(submit).toHaveAccessibleDescription(
      "Finish the X and Y position.",
    );

    // Off the 42.3 mm plate entirely (its half-width is 21.15 mm).
    await x.press("Control+a");
    await x.pressSequentially("30", { delay: 40 });
    await y.click();
    await y.press("Control+a");
    await y.pressSequentially("30", { delay: 40 });
    await expect(check).toHaveAttribute("data-verdict", "outside", {
      timeout: 30_000,
    });
    await expect(check).toContainText("Off the face outline");

    // Drill it anyway: the kernel's typed per-feature error is still what a
    // wrong hole gets, and the last-good body is untouched.
    await expect(submit).not.toHaveAttribute("aria-disabled", "true");
    await submit.click();
    await expect(page.getByTestId("eval-status")).toHaveText("Failed", {
      timeout: 60_000,
    });
    await expect(page.getByTestId("feature-error-1")).toHaveAttribute(
      "data-error-code",
      "hole_off_body",
    );
    await expect(page.getByTestId("prop-volume")).toContainText("14,236.02");
  });

  test("the placement control fits a small laptop (1280x800)", async ({
    page,
  }) => {
    // The hole editor is the tallest card in the app and the placement block
    // lives in its PINNED header, so the one thing that must be re-proved at
    // the small width is that the action row is still reachable under it.
    await page.setViewportSize({ width: 1280, height: 800 });
    const account = await seedSession(page);
    const part = await createPartViaApi(
      page,
      account.token,
      "Hole placement laptop",
    );
    await openHoleOnBackFace(page, part.id);
    await expect(page.getByTestId("hole-position-x")).toBeVisible();
    await expect(page.getByTestId("hole-frame")).toBeVisible();
    await expect(page.getByTestId("hole-submit")).toBeVisible();
    const card = await page.getByTestId("hole-editor-shell").boundingBox();
    expect(card).not.toBeNull();
    expect((card?.y ?? 0) + (card?.height ?? 0)).toBeLessThanOrEqual(800);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/hole-placement-after-1280.png`,
    });
  });

  test("the remixed vendor part ships a full package: STEP, drawing, PDF", async ({
    page,
  }) => {
    // The dogfooding gate's last question — does the whole deliverable come out
    // the other end for a part whose base body was IMPORTED, not authored?
    const account = await seedSession(page);
    const auth = { Authorization: `Bearer ${account.token}` };
    const suffix = Date.now().toString(36);
    const part = await createPartViaApi(
      page,
      account.token,
      `NEMA 17 bracket ${suffix}`,
    );
    await page.goto(`/parts/${part.id}`);
    await page.getByTestId("import-step-input").setInputFiles(STEP_FIXTURE);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 60_000,
    });
    const back = await pickFace(
      page,
      account.token,
      part.id,
      (signature) => Math.abs(signature.area_mm2 - 1689.7785) < 0.01,
    );
    await addFeature(page, account.token, part.id, "5th mount hole", {
      type: "hole",
      version: 1,
      params: {
        face: back,
        position: { x: 15.5, y: 0, z: 0 },
        diameter_mm: 3,
        depth: { kind: "through_all" },
      },
    });

    // ---- STEP out, and it round-trips back to the same solid -------------
    const stepOut = await page.request.post(
      `/api/v1/parts/${part.id}/export?format=step`,
      { headers: auth },
    );
    expect(stepOut.ok(), await stepOut.text()).toBe(true);
    expect(stepOut.headers()["content-disposition"]).toContain(
      `nema-17-bracket-${suffix}.step`,
    );
    const stepText = (await stepOut.body()).toString("utf8");
    expect(stepText.startsWith("ISO-10303-21;")).toBe(true);

    const echo = await createPartViaApi(
      page,
      account.token,
      `Round trip ${suffix}`,
    );
    await addFeature(page, account.token, echo.id, "re-import", {
      type: "import",
      version: 1,
      params: { data: stepText, format: "step", kind: "inline" },
    });
    const evaluate = async (id: string): Promise<Record<string, unknown>> => {
      const response = await page.request.post(`/api/v1/parts/${id}/evaluate`, {
        data: {},
        headers: auth,
      });
      expect(response.ok(), await response.text()).toBe(true);
      return (await response.json()) as Record<string, unknown>;
    };
    const original = (
      (await evaluate(part.id)) as {
        properties: { volume: number; topology: Record<string, number> };
      }
    ).properties;
    const reimported = (
      (await evaluate(echo.id)) as {
        properties: { volume: number; topology: Record<string, number> };
      }
    ).properties;
    // 14 236.0191 - π·1.5²·8 = 14 179.470420 mm³ (closed form), preserved
    // through the export/import round trip.
    expect(original.volume).toBeCloseTo(14179.47042, 6);
    expect(reimported.volume).toBeCloseTo(original.volume, 6);
    expect(reimported.topology).toEqual(original.topology);

    // ---- the drawing --------------------------------------------------
    const drawing = await page.request.post("/api/v1/drawings", {
      data: { name: `NEMA 17 bracket GA ${suffix}` },
      headers: auth,
    });
    expect(drawing.ok(), await drawing.text()).toBe(true);
    const drawingId = ((await drawing.json()) as { id: string }).id;
    const sheet = await page.request.post(
      `/api/v1/drawings/${drawingId}/sheets`,
      {
        data: {
          name: "Sheet 1",
          size: "A3",
          orientation: "landscape",
          projection: "third_angle",
          expected_version: 0,
          title_block: { author: "QA pass #3", notes: "Remixed vendor plate" },
        },
        headers: auth,
      },
    );
    expect(sheet.ok(), await sheet.text()).toBe(true);

    await page.goto(`/drawings/${drawingId}`);
    await page.getByTestId("drawing-part-select").selectOption(part.id);
    await page.getByTestId("drawing-autolayout").click();
    await expect(page.getByTestId("drawing-sheet")).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.getByTestId("drawing-view")).toHaveCount(4, {
      timeout: 60_000,
    });
    // The vendor part's four Ø3 holes + the remix's fifth reach the print as
    // real circles, so the projected geometry is the REMIXED body, not the
    // import alone.
    await expect(
      page.locator('[data-testid="drawing-view"] circle'),
    ).not.toHaveCount(0);
    // Auto-layout on A3 must not leave a colliding sheet unreported (audit N2).
    await expect(page.getByTestId("drawing-layout-issue")).toHaveCount(0);

    // ---- PDF + DXF out ---------------------------------------------------
    for (const format of ["pdf", "dxf", "svg"] as const) {
      const response = await page.request.post(
        `/api/v1/drawings/${drawingId}/export?format=${format}`,
        { headers: auth },
      );
      expect(response.ok(), `${format}: ${await response.text()}`).toBe(true);
      expect((await response.body()).byteLength).toBeGreaterThan(1024);
    }
  });
});

/**
 * The same imported body under a TOUCH profile. CAD viewports fail differently
 * here — the orbit rig binds one finger to ROTATE and two to pan/zoom, and a
 * touch context has no hover, so the pick affordances are the only way in.
 */
test.describe("imported-STEP remix — touch", () => {
  test.use({ hasTouch: true, viewport: { width: 1024, height: 768 } });

  test("a one-finger drag orbits the imported body", async ({ page }) => {
    const account = await seedSession(page);
    const part = await createPartViaApi(page, account.token, "Touch remix");
    await page.goto(`/parts/${part.id}`);
    await page.getByTestId("import-step-input").setInputFiles(STEP_FIXTURE);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 60_000,
    });
    await expectRenderedBody(page);

    const viewport = page.getByTestId("viewport");
    // The mesh decode is profile-independent: all 17 faces, on touch too.
    await expect
      .poll(async () => (await faceCensus(page)).total, { timeout: 30_000 })
      .toBe(17);

    const before = await canvasFingerprint(page);
    expect(before).not.toBe(0);

    // One finger, dragged across the body: an ORBIT. Playwright's touchscreen
    // only taps, so the move sequence goes through CDP.
    const box = await viewport.boundingBox();
    expect(box).not.toBeNull();
    const frame = box as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    const cx = frame.x + frame.width / 2;
    const cy = frame.y + frame.height / 2;
    const cdp = await page.context().newCDPSession(page);
    const touch = (
      type: "touchStart" | "touchMove" | "touchEnd",
      x: number,
      y: number,
    ): Promise<unknown> =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }],
      });
    await touch("touchStart", cx, cy);
    for (let step = 1; step <= 8; step += 1) {
      await touch("touchMove", cx + step * 14, cy + step * 5);
    }
    await touch("touchEnd", cx + 112, cy + 40);

    await expect
      .poll(() => canvasFingerprint(page), { timeout: 15_000 })
      .not.toBe(before);

    // The body is still on screen after the orbit — an orbit that flings the
    // camera into the void is the classic touch failure.
    await expectRenderedBody(page);
  });
});
