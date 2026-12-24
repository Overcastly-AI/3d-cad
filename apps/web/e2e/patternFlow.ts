import { expect, type Page } from "./fixtures";

import { pickDispatch, waitForSolved } from "./assemblyFlow";

/** Component-pattern e2e plumbing: parts and assemblies through the gateway,
 * the pattern dialog, and the copies' drawn poses. */

export type Entity =
  | { id: string; kind: "line"; start: XY; end: XY }
  | { id: string; kind: "circle"; center: XY; radius: number };
interface XY {
  x: number;
  y: number;
}

export function rectangle(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Entity[] {
  const p = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  return p.map((start, i) => ({
    id: `e${i + 1}`,
    kind: "line" as const,
    start,
    end: p[(i + 1) % 4] as XY,
  }));
}

export function circles(radius: number, centres: XY[]): Entity[] {
  return centres.map((center, i) => ({
    id: `h${i + 1}`,
    kind: "circle" as const,
    center,
    radius,
  }));
}

export function sketchFeature(entities: Entity[]) {
  return {
    type: "sketch",
    version: 1,
    params: {
      plane: { kind: "datum_plane", plane: "XY" },
      entities: entities.map((e) => ({ ...e, construction: false })),
      constraints: [],
    },
  };
}

/** One sketch on XY and its extrude: `depth` up, or down when negative. */
export interface Slab {
  entities: Entity[];
  depth: number;
}

/** A part from extruded sketches, through the real gateway. */
export async function solidViaApi(
  page: Page,
  token: string,
  name: string,
  slabs: Slab[],
): Promise<string> {
  const headers = { Authorization: `Bearer ${token}` };
  const part = await page.request.post("/api/v1/parts", {
    data: { name },
    headers,
  });
  expect(part.ok(), await part.text()).toBe(true);
  const partId = ((await part.json()) as { id: string }).id;
  let version = 0;
  const add = async (featureName: string, feature: unknown) => {
    const response = await page.request.post(
      `/api/v1/parts/${partId}/features`,
      {
        data: { name: featureName, feature, expected_tree_version: version },
        headers,
      },
    );
    expect(response.ok(), await response.text()).toBe(true);
    const body = (await response.json()) as {
      feature: { id: string };
      tree_version: number;
    };
    version = body.tree_version;
    return body.feature.id;
  };
  for (const [index, { entities, depth }] of slabs.entries()) {
    const sketch = await add(`Sketch${index + 1}`, sketchFeature(entities));
    await add(`Extrude${index + 1}`, {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketch },
        distance_mm: Math.abs(depth),
        operation: "add",
        direction: depth < 0 ? "reverse" : "normal",
      },
    });
  }
  return partId;
}

/** A part from one sketch extruded `depth`. */
export function partViaApi(
  page: Page,
  token: string,
  name: string,
  entities: Entity[],
  depth: number,
): Promise<string> {
  return solidViaApi(page, token, name, [{ entities, depth }]);
}

/** An assembly with instances, through the real gateway. */
export async function assemblyViaApi(
  page: Page,
  token: string,
  name: string,
  instances: {
    ref: string;
    kind?: "part" | "assembly";
    name: string;
    at: [number, number, number];
    grounded: boolean;
  }[],
): Promise<{ id: string; ids: string[] }> {
  const headers = { Authorization: `Bearer ${token}` };
  const created = await page.request.post("/api/v1/assemblies", {
    data: { name },
    headers,
  });
  expect(created.ok(), await created.text()).toBe(true);
  const id = ((await created.json()) as { id: string }).id;
  let version = 0;
  const ids: string[] = [];
  for (const instance of instances) {
    const [x, y, z] = instance.at;
    const response = await page.request.post(
      `/api/v1/assemblies/${id}/instances`,
      {
        data: {
          expected_version: version,
          ref_document_id: instance.ref,
          ref_document_kind: instance.kind ?? "part",
          name: instance.name,
          grounded: instance.grounded,
          placement: {
            position: { x, y, z },
            orientation: { x: 0, y: 0, z: 0, w: 1 },
          },
        },
        headers,
      },
    );
    expect(response.ok(), await response.text()).toBe(true);
    const body = (await response.json()) as {
      instance: { id: string };
      doc_version: number;
    };
    version = body.doc_version;
    ids.push(body.instance.id);
  }
  return { id, ids };
}

/** Click the offered edge of `instanceId` whose midpoint passes `match`. */
export async function pickEdge(
  page: Page,
  instanceId: string,
  curve: "line" | "circle",
  match: (mid: [number, number, number]) => boolean,
): Promise<void> {
  const nodes = page.locator(
    `[data-testid^="mate-axis-${instanceId}-"][data-edge-curve="${curve}"]`,
  );
  await expect(nodes.first()).toBeAttached({ timeout: 20_000 });
  const mids = await nodes.evaluateAll((all) =>
    all.map((node) => ({
      id: node.getAttribute("data-testid") ?? "",
      mid: (node.getAttribute("data-edge-mid") ?? "")
        .split(",")
        .map(Number) as [number, number, number],
    })),
  );
  const hit = mids.find((m) => match(m.mid));
  if (hit === undefined) throw new Error(`no ${curve} edge matched`);
  await pickDispatch(page, `[data-testid="${hit.id}"]`);
}

export const near = (a: number, b: number, tol = 1e-3) =>
  Math.abs(a - b) <= tol;

/** Scene poses (x, y-up, z) of the copies a pattern drew for `seedId`. */
export async function copyPoses(
  page: Page,
  seedId: string,
): Promise<number[][]> {
  return page
    .locator(`[data-group-id="${seedId}"][data-pattern-copy="true"]`)
    .evaluateAll((nodes) =>
      nodes.map((node) =>
        ["x", "y", "z"].map((k) =>
          Number(node.getAttribute(`data-solved-${k}`)),
        ),
      ),
    );
}

export async function openPatternDialog(
  page: Page,
  seedId: string,
): Promise<void> {
  await page.getByTestId("pattern-components").click();
  await expect(page.getByTestId("pattern-dialog")).toBeVisible();
  await page.getByTestId(`pattern-seed-${seedId}`).check();
}

export async function commitPattern(page: Page, rows: number): Promise<void> {
  await page.getByTestId("pattern-ok").click();
  await expect(page.getByTestId("pattern-dialog")).toBeHidden({
    timeout: 30_000,
  });
  await expect(page.getByTestId("pattern-row")).toHaveCount(rows, {
    timeout: 30_000,
  });
  await waitForSolved(page);
}

export async function patternCounts(
  page: Page,
): Promise<Record<string, string>> {
  await waitForSolved(page);
  const rows = await page
    .getByTestId("pattern-row")
    .evaluateAll((all) =>
      all.map((row) => [
        row.getAttribute("data-pattern-type") ?? "",
        row.getAttribute("data-pattern-count") ?? "",
      ]),
    );
  return Object.fromEntries(rows);
}
