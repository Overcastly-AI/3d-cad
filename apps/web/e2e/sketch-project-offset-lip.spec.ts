import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test, type Page } from "./fixtures";

import { installSceneProbe, waitForCameraStill } from "./invariants";
import { createFeature } from "./partSeed";
import {
  createPartViaApi,
  distinctCanvasColors,
  SCREENSHOT_DIR,
  seedSession,
} from "./support";
import { screenOfOcct } from "./worldScreen";
import { showFeature } from "./partBrowser";

/**
 * SKETCH-OFFSET-CHAIN, end to end: SolidWorks' Convert Entities + Offset
 * Entities, Fusion 360's Project + Offset, on the December benchmark's
 * enclosure lip (top-15 item 4, enclosure note 3).
 *
 * A 120 x 80 x 35 housing (R5 vertical rounds, a 2 mm shell open at the top)
 * gets a 1 mm x 1.5 mm locating lip on the inner half of its rim, and the lip
 * must follow the rim when the base is widened. The gestures are the ones a
 * SolidWorks user makes: sketch on the rim, P, click the rim FACE (all 16 rim
 * edges come in), F, click the outer rim, type 1, Flip inward, tick "Make the
 * chain construction", Enter; save; extrude 1.5. Then widen the base
 * 120 -> 130 through the API and the part must be the golden's closed form
 * (`revise-width-lip-offset-projected-rim-130x80x35`), not a lip left at 120.
 *
 * The same gestures on a DRAFTED housing (SKETCH-PROJECT-SPLINE: 1.5 degrees,
 * so each rim corner is an ellipse) must come to that golden's volume
 * (`revise-width-lip-offset-drafted-rim-130x80x35`, derive.py).
 *
 * The base, rounds and shell are seeded from the golden's own features.
 */
interface Housing {
  title: string;
  golden: string;
  /** The features before the rim sketch, as the user named them. */
  seed: string[];
  volumeAt: (width: number) => number;
  /** Where its pictures go, under docs/screenshots. */
  shots: string;
}

interface GoldenFeature {
  id: string;
  feature: { type: string; params: Record<string, unknown> };
}

/** The golden's closed form (expected.json `derivation`) at `width`. */
const K = 4 - Math.PI;
const volumeAt = (width: number): number => {
  const outer = width * 80 - 25 * K;
  const lip = (width - 2) * 78 - 16 * K;
  const inner = (width - 4) * 76 - 9 * K;
  return 35 * outer + 1.5 * (lip - inner) - 33 * inner;
};

const HOUSINGS: Housing[] = [
  {
    title:
      "project the rim face, offset its outer loop in, extrude, widen the base",
    golden: "revise-width-lip-offset-projected-rim-130x80x35",
    seed: ["Sketch1", "Extrude1", "Fillet1", "Shell1"],
    volumeAt,
    shots: "offset-entities/sketch-project-offset-lip",
  },
  {
    title: "a drafted rim: its elliptical corners project, offset and follow",
    golden: "revise-width-lip-offset-drafted-rim-130x80x35",
    seed: ["Sketch1", "Extrude1", "Draft1", "Fillet1", "Shell1"],
    volumeAt: (width) => (width === 120 ? 44089.604961947 : 47004.46516225),
    shots: "project-drafted-rim/lip",
  },
];

async function seedHousing(
  page: Page,
  token: string,
  partId: string,
  housing: Housing,
) {
  const path = fileURLToPath(
    new URL(
      `../../../services/geometry/goldens/${housing.golden}/model.json`,
      import.meta.url,
    ),
  );
  const golden = JSON.parse(readFileSync(path, "utf8")) as {
    features: GoldenFeature[];
  };
  const names = housing.seed;
  const ids = new Map<string, string>();
  let treeVersion = 0;
  for (const [index, name] of names.entries()) {
    const source = golden.features[index] as GoldenFeature;
    let text = JSON.stringify(source.feature);
    for (const [from, to] of ids) text = text.split(from).join(to);
    const feature = JSON.parse(text) as GoldenFeature["feature"];
    if (index === 0) setWidth(feature, 120);
    const created = await createFeature(page, token, partId, {
      name,
      feature,
      expected_tree_version: treeVersion,
    });
    ids.set(source.id, created.feature.id);
    treeVersion = created.tree_version;
  }
}

function setWidth(feature: GoldenFeature["feature"], width: number): void {
  const entities = feature.params["entities"] as {
    start: { x: number };
    end: { x: number };
  }[];
  for (const entity of entities) {
    for (const point of [entity.start, entity.end]) {
      point.x = Math.sign(point.x) * (width / 2);
    }
  }
}

async function api<T>(
  page: Page,
  token: string,
  method: "get" | "post" | "patch",
  path: string,
  data?: unknown,
): Promise<{ status: number; body: T }> {
  const response = await page.request[method](`/api/v1${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    ...(data === undefined ? {} : { data }),
  });
  return { status: response.status(), body: (await response.json()) as T };
}

interface Tree {
  tree_version: number;
  features: { id: string; name: string; feature: GoldenFeature["feature"] }[];
}

interface Evaluated {
  properties: { volume: number; bounding_box: { max: { x: number } } } | null;
  features: {
    status: string;
    data?: {
      projections?: { state: string }[];
      offsets?: { state: string }[];
    } | null;
  }[];
}

/**
 * The camera's ease is counted in frames, and a 2x software-GL frame under a
 * loaded runner is slow: allow it a minute rather than the default 20 s.
 */
const settle = (page: Page) => waitForCameraStill(page, { timeoutMs: 60_000 });

const evaluate = async (page: Page, token: string, partId: string) =>
  (await api<Evaluated>(page, token, "post", `/parts/${partId}/evaluate`)).body;

async function waitSolved(page: Page): Promise<void> {
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 60_000,
  });
}

/** Sketch on the rim face: the topmost pickable face (z = 35, the ring). */
async function sketchOnRim(page: Page, partId: string): Promise<void> {
  await page.getByTestId("new-sketch").click();
  await page.getByTestId("plane-pick-face").click();
  const nodes = page.locator('[data-testid^="plane-pick-face-"]');
  await expect(nodes.first()).toBeVisible({ timeout: 30_000 });
  let best = -1;
  let bestZ = -Infinity;
  for (let i = 0; i < (await nodes.count()); i += 1) {
    const label = (await nodes.nth(i).getAttribute("aria-label")) ?? "";
    const nums = label.match(/-?\d+(?:\.\d+)?/g) ?? [];
    const z = Number.parseFloat(nums[nums.length - 1] ?? "NaN");
    if (z > bestZ) {
      bestZ = z;
      best = i;
    }
  }
  expect(bestZ).toBeCloseTo(35, 3);
  const datum = page.waitForResponse(
    (r) =>
      r.url().includes(`/parts/${partId}/features`) &&
      r.request().method() === "POST",
  );
  await nodes.nth(best).dispatchEvent("click");
  expect((await datum).status()).toBe(201);
  await expect(page.getByTestId("sketch-step")).toHaveText("On Face", {
    timeout: 15_000,
  });
}

test.describe("SKETCH-OFFSET-CHAIN — a lip from the projected rim, offset", () => {
  // The committed shots are taken at 2x (UPDATE_SCREENSHOTS=1); the routine
  // gate runs at the suite's 1x, which software GL renders four times faster.
  test.use({ deviceScaleFactor: process.env["UPDATE_SCREENSHOTS"] ? 2 : 1 });
  for (const housing of HOUSINGS) {
    test(housing.title, async ({ page }) => {
      // The rim sketch follows the seeded features and its own datum.
      const rim = housing.seed.length + 1;
      test.setTimeout(540_000);
      await page.setViewportSize({ width: 1440, height: 900 });
      const { token } = await seedSession(page);
      const part = await createPartViaApi(page, token, "Offset lip housing");
      await seedHousing(page, token, part.id, housing);
      await installSceneProbe(page);
      await page.goto(`/parts/${part.id}`);
      await waitSolved(page);
      await expect
        .poll(() => distinctCanvasColors(page), { timeout: 30_000 })
        .toBeGreaterThan(16);

      // ---- Sketch on the rim; P; click the rim FACE ---------------------------
      await sketchOnRim(page, part.id);
      await page.keyboard.press("p");
      await expect(page.getByTestId("project-prompt")).toBeVisible();
      // The option shows once the body's edges have loaded.
      await expect(page.getByTestId("project-inner-loops")).toBeChecked({
        timeout: 30_000,
      });
      // The body's edges are on offer (their pick marks are mounted).
      await expect(
        page.locator('[data-testid^="edge-pick-"]').first(),
      ).toBeAttached({ timeout: 30_000 });
      // The sketch's own camera leaves the rim partly off screen: fit the model,
      // then, the rim being 2 mm wide, zoom in on its right side (clear of the
      // HUD) until a pointer on the face is clear of both rim edges' pick
      // corridors (12 px each).
      await page.keyboard.press("Shift+0");
      await settle(page);
      const rimGap = async () => {
        const a = await screenOfOcct(page, [60, 10, 35]);
        const b = await screenOfOcct(page, [58, 10, 35]);
        return Math.hypot(a.x - b.x, a.y - b.y);
      };
      for (let i = 0; i < 20 && (await rimGap()) < 60; i += 1) {
        const at = await screenOfOcct(page, [59, 10, 35]);
        await page.mouse.move(at.x, at.y);
        await page.mouse.wheel(0, -300);
        await settle(page);
      }
      expect(await rimGap()).toBeGreaterThan(30);
      // Mid-rim on its right side, 10 mm up: the face, clear of both edges.
      const onFace = await screenOfOcct(page, [59, 10, 35]);
      const along = await screenOfOcct(page, [60, 10, 35]);
      await page.mouse.move(onFace.x, onFace.y);
      // The face, not an edge, is under the pointer: the overlay's QA stamp.
      await expect(page.getByTestId("viewport")).toHaveAttribute(
        "data-edge-pick-face-hover",
        /\d+/,
      );
      await page.screenshot({
        path: `${SCREENSHOT_DIR}/${housing.shots}-1-face-hover.png`,
      });
      await page.mouse.click(onFace.x, onFace.y);
      // Outer loop: 4 lines + 4 rounds; inner loop: 4 lines + 4 rounds.
      await expect(page.getByTestId("project-count")).toHaveText(
        "16 projected",
      );

      // ---- F; click the outer rim; 1 mm, inward, chain to construction ------
      await page.keyboard.press("f");
      await expect(page.getByTestId("tool-offset")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await page.mouse.click(along.x, along.y);
      await expect(page.getByTestId("offset-editor")).toBeVisible();
      await page.getByTestId("offset-input").fill("1");
      await page.getByTestId("offset-flip").click();
      await expect(page.getByTestId("offset-flip")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      // A click, then the state: the panel renders through drei's <Html> root,
      // which commits a beat after the DOM toggle that `check()` reads.
      await page.getByTestId("offset-base-construction").click();
      await expect(page.getByTestId("offset-base-construction")).toBeChecked();
      await expect(page.getByTestId("offset-status")).toContainText(
        "8 curves",
        {
          // A drafted corner offsets once the first solve has fitted it.
          timeout: 30_000,
        },
      );
      // As a US keyboard sends it: with a panel open, the character 0 is a value.
      await page.keyboard.press("Shift+)");
      await settle(page);
      await page.screenshot({
        path: `${SCREENSHOT_DIR}/${housing.shots}-2-offset-preview.png`,
      });
      await page.getByTestId("offset-input").press("Enter");
      await expect(page.getByTestId("offset-editor")).toHaveCount(0);
      await expect(page.getByTestId("sketch-edit-note")).toContainText(
        "8 curves follow their chain",
      );
      await expect(page.locator('[data-kind="offset"]')).toHaveCount(1);
      await page.screenshot({
        path: `${SCREENSHOT_DIR}/${housing.shots}-3-offset-committed.png`,
      });

      // ---- Save; extrude the ring 1.5 mm --------------------------------------
      await page.keyboard.press("Escape");
      await page.getByTestId("sketch-save").click();
      await expect(page.getByTestId("sketch-strip")).toHaveCount(0, {
        timeout: 30_000,
      });
      await waitSolved(page);
      await expect(page.getByTestId("new-extrude")).toBeEnabled({
        timeout: 30_000,
      });
      await page.getByTestId("new-extrude").click();
      await page.getByTestId("extrude-distance").fill("1.5");
      await page.getByTestId("extrude-distance").press("Enter");
      await expect(page.getByTestId("feature-row")).toHaveCount(rim + 2, {
        timeout: 30_000,
      });
      await waitSolved(page);
      const at120 = await evaluate(page, token, part.id);
      expect(at120.properties?.volume ?? NaN).toBeCloseTo(
        housing.volumeAt(120),
        3,
      );
      expect(at120.features[rim]?.data?.offsets).toEqual([
        { constraint_index: 0, state: "ok", reason: null },
      ]);

      // ---- Widen the base 120 -> 130: the lip follows -------------------------
      const { body: tree } = await api<Tree>(
        page,
        token,
        "get",
        `/parts/${part.id}/features`,
      );
      const base = tree.features.find((f) => f.name === "Sketch1");
      expect(base).toBeDefined();
      const widened = structuredClone(
        base?.feature,
      ) as GoldenFeature["feature"];
      setWidth(widened, 130);
      const patched = await api(
        page,
        token,
        "patch",
        `/parts/${part.id}/features/${base?.id ?? ""}`,
        { feature: widened, expected_tree_version: tree.tree_version },
      );
      expect(patched.status).toBe(200);
      const at130 = await evaluate(page, token, part.id);
      // The golden's own derivation. A lip left at 120 cannot
      // even close a profile (a 118 mm loop around a 126 mm rim).
      expect(at130.properties?.volume ?? NaN).toBeCloseTo(
        housing.volumeAt(130),
        3,
      );
      expect(at130.properties?.bounding_box.max.x ?? NaN).toBeCloseTo(65, 6);
      expect(
        at130.features[rim]?.data?.projections?.every((p) => p.state === "ok"),
      ).toBe(true);
      expect(at130.features[rim]?.data?.offsets?.[0]?.state).toBe("ok");

      // The picture: the widened part, then its rim sketch with the offset.
      await page.reload();
      await waitSolved(page);
      await page.keyboard.press("Shift+0");
      await settle(page);
      await page.screenshot({
        path: `${SCREENSHOT_DIR}/${housing.shots}-4-widened-130.png`,
      });
      await (await showFeature(page, rim)).click({ button: "right" });
      await page.getByTestId("tree-ctx-edit").click();
      await expect(page.getByTestId("sketch-strip")).toBeVisible();
      await expect(page.locator('[data-kind="offset"]')).toHaveCount(1);
      await page.keyboard.press("Shift+0");
      await settle(page);
      await page.screenshot({
        path: `${SCREENSHOT_DIR}/${housing.shots}-5-sketch-at-130.png`,
      });
    });
  }
});
