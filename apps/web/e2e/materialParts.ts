/**
 * Parts to look at in the realistic display style, built through the real API:
 * a bracket, a wood frame, and a few plain solids to put together.
 */
import type { Page } from "@playwright/test";

import { createFeature } from "./partSeed";
import { createPartViaApi } from "./support";

interface Circle {
  x: number;
  y: number;
  r: number;
}

/** A closed outline through *points* (mm), and round holes in it. */
export function outlineSketch(
  points: readonly (readonly [number, number])[],
  holes: readonly Circle[] = [],
  plane = "XY",
) {
  return {
    plane: { kind: "datum_plane", plane },
    entities: [
      ...points.map(([x, y], i) => {
        const [x2, y2] = points[(i + 1) % points.length] as [number, number];
        return {
          id: `e${i + 1}`,
          kind: "line",
          start: { x, y },
          end: { x: x2, y: y2 },
        };
      }),
      ...holes.map(({ x, y, r }, i) => ({
        id: `c${i + 1}`,
        kind: "circle",
        center: { x, y },
        radius: r,
      })),
    ],
    constraints: [],
  };
}

export const rect = (
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): [number, number][] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/** Writes features to one part, in order. */
export class PartWriter {
  private version = 0;
  constructor(
    private readonly page: Page,
    private readonly token: string,
    readonly partId: string,
  ) {}

  async add(name: string, feature: unknown): Promise<string> {
    const made = await createFeature(this.page, this.token, this.partId, {
      name,
      feature,
      expected_tree_version: this.version,
    });
    this.version = made.tree_version;
    return made.feature.id;
  }

  /** A sketch and its extrusion; the extrusion's id, which is a new body's. */
  async extrude(
    name: string,
    sketch: unknown,
    distance: number,
    more: object = {},
  ): Promise<string> {
    const id = await this.add(`${name} sketch`, {
      type: "sketch",
      version: 1,
      params: sketch,
    });
    return this.add(name, {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: id },
        distance_mm: distance,
        operation: "add",
        direction: "normal",
        ...more,
      },
    });
  }

  /** What the part is made of, and how it looks. */
  async dress(change: object): Promise<void> {
    const response = await this.page.request.patch(
      `/api/v1/parts/${this.partId}`,
      {
        data: { ...change, expected_tree_version: this.version },
        headers: { Authorization: `Bearer ${this.token}` },
      },
    );
    if (!response.ok()) throw new Error(await response.text());
    this.version = (
      (await response.json()) as { tree_version: number }
    ).tree_version;
  }
}

/** An L bracket: two holes in the foot, a bore in the upright, soft corners. */
export async function buildBracket(part: PartWriter): Promise<string> {
  const body = await part.extrude(
    "Bracket",
    outlineSketch(
      [
        [0, 0],
        [80, 0],
        [80, 8],
        [8, 8],
        [8, 65],
        [0, 65],
      ],
      [],
      "XZ",
    ),
    50,
  );
  // An XZ sketch grows toward -Y, so the foot spans Y -50 to 0.
  await part.extrude(
    "Foot holes",
    outlineSketch(
      [],
      [
        { x: 58, y: -13, r: 5 },
        { x: 58, y: -37, r: 5 },
      ],
    ),
    20,
    { operation: "cut" },
  );
  await part.extrude(
    "Bore",
    outlineSketch([], [{ x: -25, y: 42, r: 11 }], "YZ"),
    20,
    { operation: "cut" },
  );
  await part.add("Soft edges", {
    type: "fillet",
    version: 1,
    params: { edges: { kind: "all_edges" }, radius_mm: 1.2 },
  });
  return body;
}

/**
 * A pillow block, drawn about its middle planes: a base with round corners, an
 * upright that runs tangent into the boss, a rib each side, filleted roots, a
 * stepped bore for the bearing and the shaft, a counterbored bolt hole each side.
 */
export async function buildPillowBlock(part: PartWriter): Promise<void> {
  const round = (name: string, edges: object, radius: number) =>
    part.add(name, {
      type: "fillet",
      version: 1,
      params: { edges, radius_mm: radius },
    });
  const of = (...ids: string[]) => ({
    features: ids.map((id) => ({ kind: "feature", feature_id: id })),
  });
  /** The inside corners where some features stand on another. */
  const roots = (on: string, ...standing: string[]) => ({
    kind: "between",
    a: of(...standing),
    b: of(on),
    convexity: "concave",
  });
  /** A stepped hole: half its section, turned about the line `axis`. */
  const turn = async (
    name: string,
    points: [number, number][],
    plane: string,
    axis: string,
  ) => {
    const section = await part.add(`${name} sketch`, {
      type: "sketch",
      version: 1,
      params: outlineSketch(points, [], plane),
    });
    return part.add(name, {
      type: "revolve",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: section },
        axis: { kind: "sketch_line", entity: axis },
        angle_deg: 360,
        operation: "cut",
      },
    });
  };
  const symmetric = { extent: "symmetric" };

  const base = await part.extrude(
    "Base",
    outlineSketch(rect(-75, -28, 75, 28)),
    12,
  );
  await round("Base corners", { kind: "axis_parallel", axis: "Z" }, 12);
  const upright = await part.extrude(
    "Upright",
    outlineSketch(
      [
        [44, 6],
        [44, 12],
        [27.04, 75.25],
        [-27.04, 75.25],
        [-44, 12],
        [-44, 6],
      ],
      [],
      "XZ",
    ),
    18,
    symmetric,
  );
  await part.extrude(
    "Bearing boss",
    outlineSketch([], [{ x: 0, y: 68, r: 28 }], "XZ"),
    44,
    symmetric,
  );
  const ribs = await part.extrude(
    "Ribs",
    outlineSketch(
      [
        [-23, 6],
        [23, 6],
        [23, 12],
        [17, 50],
        [-17, 50],
        [-23, 12],
      ],
      [],
      "YZ",
    ),
    10,
    symmetric,
  );
  await round("Base roots", roots(base, upright, ribs), 3);
  await round("Rib roots", roots(upright, ribs), 2);
  await turn(
    "Bearing bore",
    [
      [-23, 68],
      [-23, 89],
      [-22, 89],
      [-21, 88],
      [-8, 88],
      [-8, 81],
      [23, 81],
      [23, 68],
    ],
    "YZ",
    "e8",
  );
  const bolt = await turn(
    "Bolt hole",
    [
      [60, -1],
      [65.5, -1],
      [65.5, 6],
      [69, 6],
      [69, 13],
      [60, 13],
    ],
    "XZ",
    "e6",
  );
  await part.add("Other bolt hole", {
    type: "mirror",
    version: 1,
    params: {
      plane: { kind: "datum_plane", plane: "YZ" },
      scope: { kind: "features", ...of(bolt) },
    },
  });
}

async function newPart(
  page: Page,
  token: string,
  name: string,
): Promise<PartWriter> {
  const { id } = await createPartViaApi(page, token, name);
  return new PartWriter(page, token, id);
}

/** The steel bracket on an oak board: one part, two materials. */
export async function seedBracketOnBoard(
  page: Page,
  token: string,
): Promise<string> {
  const part = await newPart(page, token, "Shelf bracket");
  const bracket = await buildBracket(part);
  const board = await part.extrude(
    "Board",
    outlineSketch(rect(-90, -28, 40, 92), [], "YZ"),
    18,
    { merge: false, direction: "reverse" },
  );
  await part.dress({
    materials: {
      default_material: null,
      bodies: [
        { base_feature_id: bracket, material: "steel_1018" },
        { base_feature_id: board, material: "white_oak" },
      ],
    },
  });
  return part.partId;
}

/** A short stud wall with a window opening in it, sheathed on part of one side,
 * on a concrete footing: spruce, OSB, plywood and concrete, each stud a body. */
export async function seedWoodFrame(
  page: Page,
  token: string,
): Promise<string> {
  const part = await newPart(page, token, "Wood frame");
  const bodies: { base_feature_id: string; material: string }[] = [];
  /** A board seen from the front: its outline in XZ from x, z, running *deep*
   * from the wall's back face toward the viewer, or away when negative. */
  const board = async (
    name: string,
    material: string,
    [x, z]: [number, number],
    [l, h]: [number, number],
    deep: number,
  ) => {
    const id = await part.extrude(
      name,
      outlineSketch(rect(x, z, x + l, z + h), [], "XZ"),
      Math.abs(deep),
      { merge: false, direction: deep < 0 ? "reverse" : "normal" },
    );
    bodies.push({ base_feature_id: id, material });
  };
  await board("Footing", "concrete", [-80, 0], [1580, 150], 160);
  await board("Bottom plate", "southern_pine_pt", [0, 150], [1420, 38], 89);
  for (const [i, x] of [0, 406, 813, 1382].entries()) {
    await board(`Stud ${i + 1}`, "spf_lumber", [x, 188], [38, 900], 89);
  }
  await board("Top plate", "spf_lumber", [0, 1088], [1420, 38], 89);
  await board("Second top plate", "spf_lumber", [0, 1126], [1420, 38], 89);
  await board("Sill", "spf_lumber", [851, 500], [531, 38], 89);
  await board("Sheathing", "osb", [0, 150], [832, 1014], -11);
  await board("Shelf", "plywood", [851, 538], [531, 18], 150);
  await part.dress({ materials: { default_material: null, bodies } });
  return part.partId;
}

/** A motor on a plate: cast iron, anodized and bare aluminum, brass, rubber and
 * bright steel, each its own part. */
export async function seedMotorMount(
  page: Page,
  token: string,
): Promise<string> {
  const placed: { id: string; name: string; at: [number, number, number] }[] =
    [];
  const make = async (
    name: string,
    sketch: unknown,
    height: number,
    at: [number, number, number][],
    material: string,
    look?: [string, string],
  ) => {
    const part = await newPart(page, token, name);
    const body = await part.extrude(name, sketch, height);
    await part.dress({
      materials: { default_material: material, bodies: [] },
      ...(look === undefined
        ? {}
        : {
            appearances: [
              {
                base_feature_id: body,
                finish: "custom",
                look: look[0],
                color: look[1],
              },
            ],
          }),
    });
    for (const spot of at) placed.push({ id: part.partId, name, at: spot });
  };
  const corners: [number, number][] = [
    [-60, -45],
    [60, -45],
    [60, 45],
    [-60, 45],
  ];
  const disc = (r: number, bore?: number) => ({
    ...outlineSketch([], [{ x: 0, y: 0, r }]),
    ...(bore === undefined
      ? {}
      : outlineSketch(
          [],
          [
            { x: 0, y: 0, r },
            { x: 0, y: 0, r: bore },
          ],
        )),
  });
  await make(
    "Base plate",
    outlineSketch(
      rect(-75, -60, 75, 60),
      corners.map(([x, y]) => ({ x, y, r: 5 })),
    ),
    10,
    [[0, 0, 0]],
    "steel_1018",
    ["iron_cast", "#606264"],
  );
  await make(
    "Rubber foot",
    disc(13, 5),
    9,
    corners.map(([x, y]) => [x, y, -9]),
    "polypropylene",
    ["rubber", "#2a2d31"],
  );
  await make(
    "Screw",
    disc(8),
    6,
    corners.map(([x, y]) => [x, y, 10]),
    "steel_fastener",
  );
  await make("Housing", disc(38, 14), 60, [[0, 0, 10]], "aluminium_6061", [
    "aluminum_anodized",
    "#b3372c",
  ]);
  await make("End cap", disc(34, 12), 8, [[0, 0, 70]], "aluminium_6061");
  await make("Bushing", disc(12, 7), 14, [[0, 0, 70]], "brass_c360");
  await make("Shaft", disc(7), 95, [[0, 0, 15]], "stainless_304", [
    "stainless_polished",
    "#c4c3bf",
  ]);

  const headers = { Authorization: `Bearer ${token}` };
  const created = await page.request.post("/api/v1/assemblies", {
    data: { name: "Motor mount" },
    headers,
  });
  if (!created.ok()) throw new Error(await created.text());
  const assemblyId = ((await created.json()) as { id: string }).id;
  for (const [index, { id, name, at }] of placed.entries()) {
    const response = await page.request.post(
      `/api/v1/assemblies/${assemblyId}/instances`,
      {
        data: {
          expected_version: index,
          ref_document_id: id,
          ref_document_kind: "part",
          name: `${name} ${index}`,
          grounded: true,
          placement: {
            position: { x: at[0], y: at[1], z: at[2] },
            orientation: { w: 1, x: 0, y: 0, z: 0 },
          },
        },
        headers,
      },
    );
    if (!response.ok()) throw new Error(await response.text());
  }
  return assemblyId;
}
