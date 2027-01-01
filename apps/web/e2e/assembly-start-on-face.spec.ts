/**
 * ONE-FILE slice 3: a plate started on a bracket's upright, and held there.
 *
 * New component asks for a face; the plate opens in place on it, with a sketch,
 * the bracket drawn faintly around it. The upright's outline is projected and
 * extruded. Then the upright goes from 8 to 12 thick and the plate stays on its
 * face; 20 wider, and the plate does not slide. When the face is gone the plate
 * keeps its place and both workspaces say so; released, it is free.
 */
import { drawnX, pickDispatch, waitForSolved } from "./assemblyFlow";
import { expect, type Page, test } from "./fixtures";
import { installSceneProbe, waitForCameraStill } from "./invariants";
import { showFeature } from "./partBrowser";
import { createFeature } from "./partSeed";
import { SCREENSHOT_DIR, seedSession } from "./support";

const HEIGHT = 60;

/** The upright seen from above, from x 0 to *thick*. Redrawn, its lines are new
 * ones and its front slants, so nothing of the old face is left. */
const outline = (thick: number, wide: number, redrawn = false) => {
  const corners = [
    [0, 0],
    [thick, 0],
    [thick + (redrawn ? 10 : 0), wide],
    [0, wide],
  ].map(([x = 0, y = 0]) => ({ x, y }));
  return {
    plane: { kind: "datum_plane", plane: "XY" },
    entities: corners.map((start, i) => ({
      id: `${redrawn ? "n" : "e"}${i + 1}`,
      kind: "line",
      start,
      end: corners[(i + 1) % 4],
    })),
    constraints: [],
  };
};

interface Graph {
  doc_version: number;
  instances: {
    id: string;
    name: string;
    ref_document_id: string;
    placement: { position: { x: number; y: number; z: number } };
    hold?: { place: { position: { x: number; y: number; z: number } } };
  }[];
}

async function api<T>(
  page: Page,
  token: string,
  method: "get" | "post" | "patch",
  path: string,
  data?: unknown,
): Promise<T> {
  const response = await page.request[method](`/api/v1${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    ...(data === undefined ? {} : { data }),
  });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as T;
}

/** An assembly with a bracket of its own, 8 thick, and how to change it. */
async function bracketIn(page: Page, token: string) {
  const { id } = await api<{ id: string }>(page, token, "post", "/assemblies", {
    name: "Wall bracket",
  });
  const made = await api<{
    instance: { id: string };
    part: { id: string };
  }>(page, token, "post", `/assemblies/${id}/components`, {
    expected_version: 0,
    name: "Bracket",
  });
  const part = made.part.id;
  const sketch = await createFeature(page, token, part, {
    name: "Upright outline",
    feature: { type: "sketch", version: 1, params: outline(8, 60) },
    expected_tree_version: 0,
  });
  await createFeature(page, token, part, {
    name: "Upright",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketch.feature.id },
        distance_mm: HEIGHT,
        operation: "add",
        direction: "normal",
      },
    },
    expected_tree_version: sketch.tree_version,
  });
  const change = async (thick: number, wide: number, redrawn = false) => {
    const tree = await api<{ tree_version: number }>(
      page,
      token,
      "get",
      `/parts/${part}/features`,
    );
    await api(
      page,
      token,
      "patch",
      `/parts/${part}/features/${sketch.feature.id}`,
      {
        expected_tree_version: tree.tree_version,
        feature: {
          type: "sketch",
          version: 1,
          params: outline(thick, wide, redrawn),
        },
      },
    );
  };
  const graph = () => api<Graph>(page, token, "get", `/assemblies/${id}`);
  return { id, occurrence: made.instance.id, change, graph };
}

test("a plate started on a bracket's face stays on it", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const { token } = await seedSession(page);
  const s = await bracketIn(page, token);
  await installSceneProbe(page);
  await page.goto(`/assemblies/${s.id}`);
  await waitForSolved(page);

  // --- Where to start: asked, dropped, asked again --------------------------
  const button = page.getByTestId("new-component");
  const hud = page.getByTestId("new-component-hud");
  await button.click();
  await expect(hud).toContainText("Click a flat face to start on");
  await page.keyboard.press("Escape");
  await expect(hud).toHaveCount(0);
  await button.click();
  const face = `[data-testid^="mate-face-${s.occurrence}-"][aria-label*="8, 30, 30"]`;
  await expect(page.locator(face)).toBeAttached({ timeout: 60_000 });
  await page.screenshot({ path: `${SCREENSHOT_DIR}/start-on-face-1-ask.png` });
  await pickDispatch(page, face);

  // --- It opens on the face, sketching -------------------------------------
  await expect(page).toHaveURL(/\/parts\/[0-9a-f-]+\?context=/);
  await expect(page.getByTestId("sketch-step")).toHaveText("On XY");
  const banner = page.getByTestId("in-context-banner");
  await expect(banner).toContainText("in Wall bracket");
  await expect(banner).toHaveAttribute("data-loading", "false", {
    timeout: 60_000,
  });
  const plateUrl = page.url();
  await page.keyboard.press("p");
  const edges = page.locator(
    `[data-testid^="mate-axis-${s.occurrence}-"][data-edge-curve="line"]`,
  );
  await expect(edges.first()).toBeAttached({ timeout: 60_000 });
  // The four edges around the face: their middles are on x 8.
  const around = await edges.evaluateAll((nodes) =>
    nodes
      .filter(
        (node) =>
          Number((node.getAttribute("data-edge-mid") ?? "").split(",")[0]) ===
          8,
      )
      .map((node) => node.getAttribute("data-testid") ?? ""),
  );
  expect(around).toHaveLength(4);
  for (const id of around) await pickDispatch(page, `[data-testid="${id}"]`);
  await expect(page.getByTestId("project-count")).toHaveText("4 projected");
  await waitForCameraStill(page);
  await page.screenshot({
    path: `${SCREENSHOT_DIR}/start-on-face-2-sketch.png`,
  });
  await page.keyboard.press("Escape");
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0, {
    timeout: 30_000,
  });
  await expect(page.getByTestId("new-extrude")).toBeEnabled({
    timeout: 30_000,
  });
  await page.getByTestId("new-extrude").click();
  await page.getByTestId("extrude-distance").fill("5");
  await page.getByTestId("extrude-distance").press("Enter");
  await expect(page.getByTestId("feature-row")).toHaveCount(2, {
    timeout: 30_000,
  });
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 60_000,
  });
  await page.getByTestId("in-context-return").click();
  await waitForSolved(page);

  // --- Held: on the face, and not to be moved -------------------------------
  const [, plate] = (await s.graph()).instances;
  const id = plate?.id ?? "";
  /** Where the plate is drawn, and the whole of its stored place. */
  const stands = async () => {
    const at = (await s.graph()).instances.find((row) => row.id === id);
    const { x = NaN, y = NaN, z = NaN } = at?.placement.position ?? {};
    expect(await drawnX(page, id)).toBeCloseTo(x, 6);
    return [x, y, z].map((n) => Math.round(n * 1e6) / 1e6);
  };
  const volume = async () =>
    (
      await api<{ properties: { volume: number } }>(
        page,
        token,
        "post",
        `/parts/${plate?.ref_document_id ?? ""}/evaluate`,
      )
    ).properties.volume;
  expect(await stands()).toEqual([8, 30, 30]);
  expect(await volume()).toBeCloseTo(60 * HEIGHT * 5, 6);
  await page.getByTestId("instance-row").last().getByRole("treeitem").click();
  await expect(page.getByTestId("selected-held-on")).toContainText("Bracket");
  await expect(page.getByTestId("move-instance")).toBeDisabled();
  await page.screenshot({ path: `${SCREENSHOT_DIR}/start-on-face-3-held.png` });

  // --- 12 thick carries it; 20 wider does not slide it ----------------------
  const reopen = async () => {
    await page.reload();
    await waitForSolved(page);
  };
  const { doc_version } = await s.graph();
  await s.change(12, 60);
  await reopen();
  expect(await stands()).toEqual([12, 30, 30]);
  await expect
    .poll(
      async () => (await s.graph()).instances[1]?.hold?.place.position.x ?? 0,
    )
    .toBeCloseTo(12, 9);
  // Its last place is stored without an edit of the assembly.
  expect((await s.graph()).doc_version).toBe(doc_version);
  await s.change(12, 80);
  await reopen();
  expect(await stands()).toEqual([12, 30, 30]);
  // What was drawn from the face follows its size.
  await expect.poll(volume).toBeCloseTo(80 * HEIGHT * 5, 6);

  // --- The face is gone: it stays, and that is said -------------------------
  await s.change(12, 80, true);
  await reopen();
  await expect(page.getByTestId(`hold-lost-${id}`)).toContainText(
    "It stays where it last was.",
  );
  expect(await stands()).toEqual([12, 30, 30]);
  await page.screenshot({ path: `${SCREENSHOT_DIR}/start-on-face-4-lost.png` });
  await page.goto(plateUrl);
  await expect(banner).toHaveAttribute("data-loading", "false", {
    timeout: 60_000,
  });
  const lost = page.locator('[data-testid^="in-context-error-"]');
  // All four, said once, and each marked in the sketch.
  await expect(lost).toHaveCount(1);
  await expect(lost).toContainText("Sketch1, 4 edges:");
  await showFeature(page, 0);
  await page.getByTestId("feature-select-0").dblclick();
  await expect(page.getByTestId("projection-sick")).toHaveCount(4);
  await page.screenshot({
    path: `${SCREENSHOT_DIR}/start-on-face-5-lost-edges.png`,
  });

  // --- Released it is free; undone it is held, and then was never made ------
  await page.goto(`/assemblies/${s.id}`);
  await waitForSolved(page);
  await page.getByTestId("instance-row").last().getByRole("treeitem").click();
  await page.getByTestId("selected-release").click();
  await expect(page.getByTestId("selected-held-on")).toHaveCount(0);
  await waitForSolved(page);
  expect(await stands()).toEqual([12, 30, 30]);
  await expect(page.getByTestId("move-instance")).toBeEnabled();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId(`hold-lost-${id}`)).toBeVisible({
    timeout: 30_000,
  });
  await waitForSolved(page);
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("instance-row")).toHaveCount(1);
});
