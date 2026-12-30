/**
 * A small machine with what the assembly's tree has to show: a part used four
 * times, library screws, parts that are fixed, joined or loose, and joints that
 * hold. `breakJoint` adds one that cannot.
 */
import type { Page } from "@playwright/test";

import { get, rim } from "./fastenerFlow";
import { outlineSketch, PartWriter, rect } from "./materialParts";
import { createPartViaApi, seedSession } from "./support";

const CORNERS = [
  [-60, -45],
  [60, -45],
  [60, 45],
  [-60, 45],
] as const;

export interface DriveUnit {
  token: string;
  assemblyId: string;
  /** Instance id by component name. */
  ids: ReadonlyMap<string, string>;
}

export async function seedDriveUnit(page: Page): Promise<DriveUnit> {
  const { token } = await seedSession(page);
  const part = async (
    name: string,
    sketch: unknown,
    height: number,
    material: string,
  ) => {
    const { id } = await createPartViaApi(page, token, name);
    const writer = new PartWriter(page, token, id);
    await writer.extrude(name, sketch, height);
    await writer.dress({
      materials: { default_material: material, bodies: [] },
    });
    return id;
  };
  const ring = (r: number, bore: number) => ({
    ...outlineSketch(
      [],
      [
        { x: 0, y: 0, r },
        { x: 0, y: 0, r: bore },
      ],
    ),
  });
  const base = await part(
    "Base plate",
    outlineSketch(
      rect(-75, -60, 75, 60),
      CORNERS.map(([x, y]) => ({ x, y, r: 4.5 })),
    ),
    10,
    "steel_1018",
  );
  const foot = await part("Rubber foot", ring(13, 4.5), 9, "polypropylene");
  const housing = await part("Housing", ring(38, 14), 60, "aluminium_6061");
  const cap = await part("End cap", ring(34, 12), 8, "aluminium_6061");
  const shaft = await part(
    "Shaft",
    outlineSketch([], [{ x: 0, y: 0, r: 7 }]),
    95,
    "stainless_304",
  );

  const headers = { Authorization: `Bearer ${token}` };
  const post = async (path: string, data: object) => {
    const response = await page.request.post(path, { data, headers });
    if (!response.ok()) throw new Error(await response.text());
    return (await response.json()) as { id: string; instance: { id: string } };
  };
  const { id: assemblyId } = await post("/api/v1/assemblies", {
    name: "Drive unit",
  });
  const path = `/api/v1/assemblies/${assemblyId}`;
  let version = 0;
  const placed: string[] = [];
  const place = async (
    ref: string,
    name: string,
    [x, y, z]: readonly [number, number, number],
    grounded = false,
  ) => {
    const { instance } = await post(`${path}/instances`, {
      expected_version: version++,
      ref_document_id: ref,
      ref_document_kind: "part",
      name,
      grounded,
      placement: {
        position: { x, y, z },
        orientation: { w: 1, x: 0, y: 0, z: 0 },
      },
    });
    placed.push(instance.id);
    return instance.id;
  };
  const baseId = await place(base, "Base plate <1>", [0, 0, 0], true);
  const feet: string[] = [];
  for (const [i, [x, y]] of CORNERS.entries())
    feet.push(await place(foot, `Rubber foot <${i + 1}>`, [x, y, -9]));
  const housingId = await place(housing, "Housing <1>", [0, 0, 10], true);
  const capId = await place(cap, "End cap <1>", [0, 0, 70]);
  await place(shaft, "Shaft <1>", [0, 0, 15]);

  const join = async (motion: string, a: object, b: object) =>
    post(`${path}/mates`, {
      expected_version: version++,
      mate: { type: "joint", motion, a, b },
    });
  for (const [i, corner] of CORNERS.entries())
    await join(
      "rigid",
      rim(feet[i] as string, [0, 0], 9, 9),
      rim(baseId, [...corner], 0, 9),
    );
  await join(
    "revolute",
    rim(housingId, [0, 0], 60, 28),
    rim(capId, [0, 0], 0, 24),
  );
  await post(`${path}/fasteners`, {
    expected_version: version++,
    fastener: { kind: "socket_head_cap_screw", size: "m8", length_mm: 16 },
    stack: null,
    holes: CORNERS.map((corner) => ({
      origin: rim(baseId, [...corner], 10, 9),
    })),
  });

  const graph = await get<{ instances: { id: string; name: string }[] }>(
    page,
    token,
    path,
  );
  return {
    token,
    assemblyId,
    ids: new Map(graph.instances.map(({ id, name }) => [name, id])),
  };
}

/** A joint between two parts that are both fixed, where neither can move. */
export async function breakJoint(page: Page, unit: DriveUnit): Promise<string> {
  const path = `/api/v1/assemblies/${unit.assemblyId}`;
  const { doc_version } = await get<{ doc_version: number }>(
    page,
    unit.token,
    path,
  );
  const response = await page.request.post(`${path}/mates`, {
    headers: { Authorization: `Bearer ${unit.token}` },
    data: {
      expected_version: doc_version,
      mate: {
        type: "joint",
        motion: "revolute",
        a: rim(unit.ids.get("Base plate <1>") as string, [-60, -45], 10, 9),
        b: rim(unit.ids.get("Housing <1>") as string, [0, 0], 0, 28),
      },
    },
  });
  if (!response.ok()) throw new Error(await response.text());
  return ((await response.json()) as { mate: { id: string } }).mate.id;
}
