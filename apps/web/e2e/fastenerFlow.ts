/** Bolted joints in the browser: plates with holes, rim picks and the insert
 * dialog's preview. Shared by the fastener specs. */
import { pickDispatch, waitForSolved } from "./assemblyFlow";
import { expect, type Page } from "./fixtures";
import { rectangleSketch } from "./partSeed";
import { waitForFrames } from "./support";

export const HOLES = [12, 30, 48];

export async function post(
  page: Page,
  token: string,
  path: string,
  data: unknown,
) {
  const response = await page.request.post(path, {
    data,
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as Record<string, never>;
}

/** A 60 x 30 x 10 plate with three Ø6.6 holes, unless told otherwise. */
export async function plate(
  page: Page,
  token: string,
  name: string,
  {
    holes = HOLES.map((x) => [x, 15]),
    width = 60,
    height = 30,
    thickness = 10,
    direction = "normal",
  }: {
    holes?: number[][];
    width?: number;
    height?: number;
    thickness?: number;
    /** "reverse" hangs the plate below z = 0. */
    direction?: "normal" | "reverse";
  } = {},
): Promise<string> {
  const { id } = (await post(page, token, "/api/v1/parts", {
    name,
  })) as unknown as { id: string };
  const outline = rectangleSketch(0, 0, width, height);
  const sketch = (await post(page, token, `/api/v1/parts/${id}/features`, {
    name: "Sketch1",
    feature: {
      type: "sketch",
      version: 1,
      params: {
        ...outline,
        entities: [
          ...outline.entities,
          ...holes.map(([x, y], i) => ({
            id: `h${i}`,
            kind: "circle",
            center: { x, y },
            radius: 3.3,
            construction: false,
          })),
        ],
      },
    },
    expected_tree_version: 0,
  })) as unknown as { feature: { id: string }; tree_version: number };
  await post(page, token, `/api/v1/parts/${id}/features`, {
    name: "Extrude1",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketch.feature.id },
        distance_mm: thickness,
        operation: "add",
        direction,
      },
    },
    expected_tree_version: sketch.tree_version,
  });
  return id;
}

/** Hole features in a plate's top face, which has none yet and is `area` big
 * about `centre`. `params` is each one's own (type, thread, depth). */
export async function drill(
  page: Page,
  token: string,
  partId: string,
  top: { x: number; y: number; z: number },
  area: number,
  holes: readonly {
    at: [number, number];
    diameter: number;
    /** Width of the recess at the face. */
    mouth?: number;
    params?: object;
  }[],
) {
  const path = `/api/v1/parts/${partId}/features`;
  const tree = await get<{
    tree_version: number;
    features: { id: string }[];
  }>(page, token, path);
  let version = tree.tree_version;
  let left = area;
  let moment = { x: area * top.x, y: area * top.y };
  for (const [i, hole] of holes.entries()) {
    const [x, y] = hole.at;
    const added = (await post(page, token, path, {
      name: `Hole${i + 1}`,
      expected_tree_version: version,
      feature: {
        type: "hole",
        version: 1,
        params: {
          face: {
            kind: "subshape",
            subshape_type: "face",
            feature_id: tree.features[1]?.id,
            selector: {
              selector_version: 1,
              signature: {
                normal: { x: 0, y: 0, z: 1 },
                centroid: { x: moment.x / left, y: moment.y / left, z: top.z },
                area_mm2: left,
              },
            },
          },
          position: { x, y, z: top.z },
          diameter_mm: hole.diameter,
          depth: { kind: "through_all" },
          ...hole.params,
        },
      },
    })) as unknown as { tree_version: number };
    version = added.tree_version;
    const cut = (Math.PI * (hole.mouth ?? hole.diameter) ** 2) / 4;
    left -= cut;
    moment = { x: moment.x - cut * x, y: moment.y - cut * y };
  }
}

/** The parts list, as the page shows it. */
export async function billed(page: Page, lines: Record<string, number>) {
  await page.getByTestId("inspector-view-bom").click();
  for (const [name, quantity] of Object.entries(lines)) {
    const row = page.getByTestId("bom-row").filter({
      has: page.getByTestId("bom-name").getByText(name, { exact: true }),
    });
    await expect(row.getByTestId("bom-quantity")).toHaveText(String(quantity), {
      timeout: 20_000,
    });
  }
}

/** Solved, from any inspector view: `waitForSolved` reads the Solve view's. */
export async function solved(page: Page) {
  await page.getByTestId("inspector-view-solve").click();
  await waitForSolved(page);
}

export interface Graph {
  doc_version: number;
  instances: { id: string; name: string; placement: { position: Z } }[];
  mates: { mate: { fastener?: { role: string } } }[];
  patterns: { pattern: { seed_instance_ids: string[] } }[];
}
interface Z {
  z: number;
}

export async function get<T>(
  page: Page,
  token: string,
  path: string,
): Promise<T> {
  const response = await page.request.get(path, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as T;
}

/** Change numbers of a part's first `type` feature. */
export async function resize(
  page: Page,
  token: string,
  partId: string,
  type: string,
  params: object,
) {
  const path = `/api/v1/parts/${partId}/features`;
  const tree = await get<{
    tree_version: number;
    features: { id: string; feature: { type: string; params: object } }[];
  }>(page, token, path);
  const found = tree.features.find((f) => f.feature.type === type);
  if (found === undefined) throw new Error(`no ${type}`);
  const response = await page.request.patch(`${path}/${found.id}`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      expected_tree_version: tree.tree_version,
      feature: {
        ...found.feature,
        params: { ...found.feature.params, ...params },
      },
    },
  });
  expect(response.ok(), await response.text()).toBe(true);
}

/** A hole's rim on a plate, as a joint names it. */
export const rim = (
  instance: string,
  [x = 0, y = 0]: number[],
  z: number,
  diameter = 6.6,
) => {
  const seam = { x: x + diameter / 2, y, z };
  return {
    instance_id: instance,
    kind: "circle_centre",
    signature: {
      curve: "circle",
      end_a: seam,
      end_b: seam,
      midpoint: { x: x - diameter / 2, y, z },
      length_mm: Math.PI * diameter,
    },
  };
};

/** The solved height of every placed part, by the name of its component. */
export async function heights(page: Page, token: string, assemblyId: string) {
  const request = await get<{ instances: { instance_id: string }[] }>(
    page,
    token,
    `/api/v1/assemblies/${assemblyId}/evaluation-request`,
  );
  const solved = (await post(
    page,
    token,
    "/api/v1/geometry/assembly/evaluate",
    request,
  )) as unknown as {
    instances: {
      instance_id: string;
      placement: { position: Z };
      pattern?: { seed_instance_id: string } | null;
    }[];
    mate_errors: unknown[];
  };
  expect(solved.mate_errors).toEqual([]);
  const graph = await get<Graph>(
    page,
    token,
    `/api/v1/assemblies/${assemblyId}`,
  );
  const names = new Map(graph.instances.map((i) => [i.id, i.name]));
  const out: Record<string, number[]> = {};
  for (const row of solved.instances) {
    const name = names.get(row.pattern?.seed_instance_id ?? row.instance_id);
    (out[name ?? "?"] ??= []).push(
      Math.round(row.placement.position.z * 1e6) / 1e6,
    );
  }
  return out;
}

/** Place parts one after the other, grounded, each `z` up. */
export async function stackParts(
  page: Page,
  token: string,
  name: string,
  parts: readonly { ref: string; name: string; z: number }[],
): Promise<{ assemblyId: string; ids: string[] }> {
  const { id: assemblyId } = (await post(page, token, "/api/v1/assemblies", {
    name,
  })) as unknown as { id: string };
  const ids: string[] = [];
  for (const [index, part] of parts.entries()) {
    const added = (await post(
      page,
      token,
      `/api/v1/assemblies/${assemblyId}/instances`,
      {
        expected_version: index,
        ref_document_id: part.ref,
        ref_document_kind: "part",
        name: part.name,
        grounded: true,
        placement: {
          position: { x: 0, y: 0, z: part.z },
          orientation: { w: 1, x: 0, y: 0, z: 0 },
        },
      },
    )) as unknown as { instance: { id: string } };
    ids.push(added.instance.id);
  }
  return { assemblyId, ids };
}

/** Click the rim of the hole at `x`, on the face at part height `z`; `within`
 * is a little over the rim's radius. */
export async function pickRim(
  page: Page,
  instanceId: string,
  x: number,
  z: number,
  y?: number,
  within = 3.4,
) {
  const nodes = page.locator(
    `[data-testid^="mate-axis-${instanceId}-"][data-edge-curve="circle"]`,
  );
  await expect(nodes.first()).toBeAttached({ timeout: 20_000 });
  const rims = await nodes.evaluateAll((all) =>
    all.map((node) => ({
      id: node.getAttribute("data-testid") ?? "",
      mid: (node.getAttribute("data-edge-mid") ?? "").split(",").map(Number),
    })),
  );
  const hit = rims.find(
    ({ mid }) =>
      Math.abs((mid[0] ?? 0) - x) < within &&
      (y === undefined || Math.abs((mid[1] ?? 0) - y) < within) &&
      Math.abs((mid[2] ?? 0) - z) < 1e-3,
  );
  if (hit === undefined) throw new Error(`no rim at x=${x}, z=${z}`);
  await pickDispatch(page, `[data-testid="${hit.id}"]`);
}

/** Long enough for a busy machine: a change is solved and drawn twice over. */
const PREVIEW_MS = 90_000;

/** The dialog has solved and drawn `count` fasteners. */
export async function previewed(page: Page, count: number) {
  const dialog = page.getByTestId("fastener-dialog");
  await expect(dialog).toHaveAttribute("data-previewing", "false", {
    timeout: PREVIEW_MS,
  });
  await expect(dialog).toHaveAttribute("data-preview-count", String(count), {
    timeout: PREVIEW_MS,
  });
}

export async function insert(page: Page, rows: number) {
  await expect(page.getByTestId("fastener-ok")).toBeEnabled({
    timeout: PREVIEW_MS,
  });
  await page.getByTestId("fastener-ok").click();
  await expect(page.getByTestId("fastener-dialog")).toBeHidden({
    timeout: PREVIEW_MS,
  });
  await expect(page.getByTestId("instance-row")).toHaveCount(rows, {
    timeout: 30_000,
  });
  await waitForSolved(page);
}

/**
 * The assembly cut open for a screenshot. Assemblies have no section view, so
 * their STEP is imported into a part and that part's Section view cuts it
 * through the bolts, `offset` along XZ's normal. Leaves the page on the part.
 * It checks nothing about fasteners, so it only runs when shots are taken.
 */
export async function openInSection(
  page: Page,
  token: string,
  assemblyId: string,
  offset: number,
  path: string,
) {
  if (!process.env.UPDATE_SCREENSHOTS) return;
  const headers = { Authorization: `Bearer ${token}` };
  const request = (await (
    await page.request.get(
      `/api/v1/assemblies/${assemblyId}/evaluation-request`,
      { headers },
    )
  ).json()) as object;
  const step = await page.request.post("/api/v1/geometry/assembly/export", {
    headers,
    data: { ...request, format: "step" },
  });
  expect(step.ok(), await step.text()).toBe(true);
  const { id } = (await post(page, token, "/api/v1/parts", {
    name: "Joint in section",
  })) as unknown as { id: string };
  const imported = await page.request.post(
    `/api/v1/parts/${id}/features/import?expected_tree_version=0`,
    {
      headers: { ...headers, "Content-Type": "application/octet-stream" },
      data: await step.body(),
    },
  );
  expect(imported.ok(), await imported.text()).toBe(true);
  await page.goto(`/parts/${id}`);
  await expect(page.getByTestId("inspect-more")).toBeEnabled({
    timeout: 60_000,
  });
  await page.getByTestId("inspect-more").click();
  await page.getByTestId("section-tool").click();
  await page.getByTestId("section-plane-XZ").click();
  const field = page.getByTestId("section-offset");
  await field.fill(String(offset));
  await field.press("Enter");
  await expect(page.getByTestId("section-readout")).toHaveAttribute(
    "data-offset-mm",
    String(offset),
  );
  await page.getByTestId("view-front").click();
  // Twice: the turn to the front is timed, so a slow machine draws it in few.
  await waitForFrames(page, 3);
  await waitForFrames(page, 3);
  await page.screenshot({ path });
}
