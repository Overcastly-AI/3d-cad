import { describe, expect, it } from "vitest";

import type { EvaluateAssemblyRequest, MateResponse } from "../api/assemblies";
import type { FastenerCatalog, FastenerPreview } from "../api/fasteners";
import type { OverlayResult } from "../api/measure";
import type { FeatureTreeResponse } from "../api/parts";
import {
  fastenerPreviewRequest,
  previewFastenerId,
  previewJointId,
} from "./fastenerPreview";
import {
  calloutsOf,
  defaultLength,
  type FastenerForm,
  fitOfHole,
  type HoleCallout,
  holeTakes,
  NEW_FASTENER,
  planFastener,
  readRims,
  readStack,
  type Rim,
  seatRim,
  type StackPart,
} from "./fasteners";
import { lengthNote } from "../components/FastenerPanel";
import { withWholeStacks } from "./fastenerStacks";
import type { Vec3 } from "./placement";

const LENGTHS = [10, 12, 16, 20, 25, 30, 35, 40, 45, 50];
const sizes = (lengths: number[], heights: [number, number, number]) => [
  {
    size: "m6" as const,
    label: "M6",
    lengths_mm: lengths,
    height_mm: heights[0],
  },
  {
    size: "m8" as const,
    label: "M8",
    lengths_mm: lengths,
    height_mm: heights[1],
  },
  {
    size: "m10" as const,
    label: "M10",
    lengths_mm: lengths,
    height_mm: heights[2],
  },
];
const CATALOG: FastenerCatalog = {
  types: [
    {
      kind: "socket_head_cap_screw",
      title: "Socket head cap screw",
      standard: "ISO 4762",
      sizes: sizes(LENGTHS, [6, 8, 10]),
    },
    {
      kind: "plain_washer",
      title: "Plain washer",
      standard: "ISO 7089",
      sizes: sizes([], [1.6, 1.6, 2]),
    },
    {
      kind: "hex_nut",
      title: "Hex nut",
      standard: "ISO 4032",
      sizes: sizes([], [5.2, 6.8, 8.4]),
    },
  ],
  holes: [
    {
      size: "m6",
      nominal_diameter_mm: 6,
      pitch_mm: 1,
      clearance_fine_mm: 6.4,
      clearance_medium_mm: 6.6,
      clearance_coarse_mm: 7,
      tapped_min_mm: 4.917,
      tapped_max_mm: 5.153,
    },
    {
      size: "m8",
      nominal_diameter_mm: 8,
      pitch_mm: 1.25,
      clearance_fine_mm: 8.4,
      clearance_medium_mm: 9,
      clearance_coarse_mm: 10,
      tapped_min_mm: 6.647,
      tapped_max_mm: 6.912,
    },
    {
      size: "m10",
      nominal_diameter_mm: 10,
      pitch_mm: 1.5,
      clearance_fine_mm: 10.5,
      clearance_medium_mm: 11,
      clearance_coarse_mm: 12,
      tapped_min_mm: 8.376,
      tapped_max_mm: 8.676,
    },
  ],
};

const UPRIGHT = { w: 1, x: 0, y: 0, z: 0 };
const at = (x: number, y: number, z: number) => ({
  position: { x, y, z },
  orientation: UPRIGHT,
});

/** A circle about +Z as the overlay serves it: 25 points, closed. */
function circle(cx: number, cy: number, z: number, d: number) {
  const r = d / 2;
  const point = (t: number): Vec3 => ({
    x: cx + r * Math.cos(t),
    y: cy + r * Math.sin(t),
    z,
  });
  const polyline = Array.from({ length: 25 }, (_, i) =>
    point((2 * Math.PI * i) / 24),
  );
  return {
    kind: "circle" as const,
    start: point(0),
    end: point(0),
    polyline,
    signature: {
      curve: "circle" as const,
      length: Math.PI * d,
      midpoint: point(Math.PI),
      end_a: point(0),
      end_b: point(0),
    },
  };
}

const plane = (index: number, z: number, up: boolean) => ({
  index,
  planar: true,
  signature: {
    normal: { x: 0, y: 0, z: up ? 1 : -1 },
    centroid: { x: 3, y: 4, z },
    area: 100,
  },
});

/** A slab from z = 0 to `t` with holes given as [diameter, z of each rim]. */
function overlay(
  t: number,
  circles: [number, number][],
  floors: [number, boolean][] = [],
): OverlayResult {
  return {
    part_id: "p",
    tree_version: 1,
    vertices: [],
    edges: circles.map(([d, z]) => circle(0, 0, z, d)),
    faces: [
      plane(0, 0, false),
      plane(1, t, true),
      ...floors.map(([z, up], i) => plane(2 + i, z, up)),
    ],
  } as unknown as OverlayResult;
}

const part = (
  id: string,
  z: number,
  pick: OverlayResult,
  callouts: HoleCallout[] = [],
  isScrew = false,
): StackPart => ({
  id,
  placement: at(0, 0, z),
  rims: readRims(pick),
  callouts,
  isScrew,
});

/** A 10 mm plate with one Ø6.6 through hole: rim 0 on top, rim 1 below. */
const PLATE = overlay(10, [
  [6.6, 10],
  [6.6, 0],
]);

const plan = (
  parts: StackPart[],
  picks: [string, number][],
  form: Partial<FastenerForm> = {},
) =>
  planFastener(
    { ...NEW_FASTENER, ...form },
    picks.map(([instanceId, index]) => ({
      instanceId,
      index,
      signature: (parts.find((p) => p.id === instanceId)?.rims[index] as Rim)
        .signature,
    })),
    parts,
    CATALOG,
  );

describe("readRims", () => {
  it("reads the diameter, and points the axis out of the face", () => {
    const [top, bottom] = readRims(PLATE) as [Rim, Rim];
    expect(top.diameter).toBeCloseTo(6.6, 9);
    expect(top.axis.z).toBeCloseTo(1, 12);
    expect(bottom.axis.z).toBeCloseTo(-1, 12);
    expect(top.onFace && bottom.onFace).toBe(true);
  });
});

describe("the size a hole was made for", () => {
  it("takes the Hole feature's thread over the diameter", () => {
    // Ø8.5 is M10's tap drill, and also inside M8's clearance range.
    const said = [{ diameter: 8.5, nominal: 10, pitch: 1.5 }];
    expect(fitOfHole(8.5, said, CATALOG)).toEqual({
      size: "m10",
      kind: "tapped",
      callout: true,
    });
    expect(fitOfHole(8.5, [], CATALOG)?.size).toBe("m8");
  });

  it("never offers a library size for another thread", () => {
    const fine = [{ diameter: 7, nominal: 8, pitch: 1 }];
    expect(fitOfHole(7, fine, CATALOG)).toBeNull();
  });

  it.each([
    [6.4, "m6", "clearance"],
    [7, "m6", "clearance"],
    [5, "m6", "tapped"],
    [6.8, "m6", "clearance"],
    [6, "m6", "clearance"],
    [9, "m8", "clearance"],
    [11, "m10", "clearance"],
  ] as const)("reads Ø%s as %s %s", (d, size, kind) => {
    expect(fitOfHole(d, [], CATALOG)).toMatchObject({ size, kind });
  });

  it("says nothing for a hole no size is made for", () => {
    expect(fitOfHole(40, [], CATALOG)).toBeNull();
    expect(fitOfHole(3, [], CATALOG)).toBeNull();
  });

  it("tells a loose hole from one the screw cannot enter", () => {
    expect(holeTakes(6.6, [], "m6", CATALOG)).toBe("yes");
    expect(holeTakes(5, [], "m6", CATALOG)).toBe("yes");
    expect(holeTakes(9, [], "m6", CATALOG)).toBe("loose");
    expect(holeTakes(6.6, [], "m8", CATALOG)).toBe("tight");
  });
});

describe("where it seats", () => {
  const bored = overlay(
    10,
    [
      [11, 10],
      [11, 3.5],
      [6.6, 3.5],
      [6.6, 0],
    ],
    [[3.5, true]],
  );
  const suits = (d: number) => fitOfHole(d, [], CATALOG) !== null;

  it("goes to the counterbore's floor when its mouth is picked", () => {
    expect(seatRim(readRims(bored), 0, suits)?.index).toBe(2);
    // Ø11 alone would read as an M10 clearance hole.
    expect(plan([part("a", 0, bored)], [["a", 0]]).spec.size).toBe("m6");
  });

  it("stays on the picked rim of a plain hole", () => {
    expect(seatRim(readRims(PLATE), 0, suits)?.index).toBe(0);
    expect(seatRim(readRims(PLATE), 1, suits)?.index).toBe(1);
  });
});

describe("the length", () => {
  it("clamps both plates, and leaves room for the nut and one thread", () => {
    const parts = [part("top", 10, PLATE), part("low", 0, PLATE)];
    const made = plan(parts, [["top", 0]]);
    expect(made.stack).toMatchObject({
      grip: 20,
      through: true,
      thread: null,
    });
    // 20 + 5.2 + 1 = 26.2, so the next listed length up.
    expect(made.spec).toEqual({
      kind: "socket_head_cap_screw",
      size: "m6",
      length_mm: 30,
    });
  });

  it("does not reach across a gap, or count a screw already there", () => {
    const parts = [
      part("top", 30, PLATE),
      part("low", 0, PLATE),
      part(
        "screw",
        0,
        overlay(30, [
          [6, 30],
          [6, 0],
        ]),
        [],
        true,
      ),
    ];
    expect(plan(parts, [["top", 0]]).stack?.grip).toBe(10);
  });

  it("reads the stack from underneath as well", () => {
    const parts = [part("top", 10, PLATE), part("low", 0, PLATE)];
    expect(plan(parts, [["low", 1]]).stack?.grip).toBe(20);
  });

  it("engages one diameter in a tapped block, short of a blind bottom", () => {
    const blind = overlay(30, [
      [5, 30],
      [5, 18],
    ]);
    const parts = [
      part("top", 30, PLATE),
      part("block", 0, blind, [{ diameter: 5, nominal: 6, pitch: 1 }]),
    ];
    const made = plan(parts, [["top", 0]]);
    expect(made.stack?.thread).toEqual({
      start: 10,
      depth: 12,
      through: false,
    });
    expect(made.spec.length_mm).toBe(16);
  });

  it("stops short of a blind bottom shallower than one diameter", () => {
    const stack = {
      grip: 14,
      through: false,
      thread: { start: 10, depth: 4, through: false },
      far: null,
    };
    expect(defaultLength(LENGTHS, "m6", stack, CATALOG)).toBe(12);
  });

  it("takes the longest any picked hole needs", () => {
    const parts = [
      part("top", 10, PLATE),
      part("low", 0, PLATE),
      { ...part("alone", 0, PLATE), placement: at(50, 0, 0) },
    ];
    expect(
      plan(parts, [
        ["alone", 0],
        ["top", 0],
      ]).spec.length_mm,
    ).toBe(30);
  });

  it("keeps a chosen length the size lists, and drops one it does not", () => {
    const parts = [part("top", 0, PLATE)];
    expect(plan(parts, [["top", 0]], { length: 45 }).spec.length_mm).toBe(45);
    expect(plan(parts, [["top", 0]], { length: 47 }).spec.length_mm).toBe(20);
  });

  it("sends no length for a nut", () => {
    const made = plan([part("a", 0, PLATE)], [["a", 1]], { kind: "hex_nut" });
    expect(made.spec).toEqual({ kind: "hex_nut", size: "m6" });
  });

  it("follows a turned part", () => {
    // Quarter turn about X: the plate's +Z looks along -Y.
    const s = Math.SQRT1_2;
    const turned: StackPart = {
      ...part("top", 0, PLATE),
      placement: {
        position: { x: 0, y: 5, z: 7 },
        orientation: { w: s, x: s, y: 0, z: 0 },
      },
    };
    const rim = turned.rims[0] as Rim;
    expect(readStack([turned], "top", rim, "m6", CATALOG)?.grip).toBeCloseTo(
      10,
      9,
    );
  });
});

describe("before a hole says anything", () => {
  it("offers M6 and marks it a guess", () => {
    const made = plan([], []);
    expect(made.spec.size).toBe("m6");
    expect(made.sizeGuessed).toBe(true);
    expect(plan([], [], { size: "m8" }).sizeGuessed).toBe(false);
  });
});

describe("calloutsOf", () => {
  it("reads tapped holes only", () => {
    const hole = (thread: unknown) => ({
      type: "hole",
      version: 1,
      params: { diameter_mm: 5, thread },
    });
    const features = [
      hole({ nominal_diameter_mm: 6, pitch_mm: 1 }),
      hole(null),
      { type: "sketch", version: 1, params: {} },
    ] as unknown as FeatureTreeResponse["features"][number]["feature"][];
    expect(calloutsOf(features)).toEqual([
      { diameter: 5, nominal: 6, pitch: 1 },
    ]);
  });
});

describe("fastenerPreviewRequest", () => {
  it("appends one jointed fastener per hole and leaves the rest alone", () => {
    const base = {
      assembly_id: "asm",
      version: 3,
      instances: [{ instance_id: "top" }],
      mates: [{ mate_id: "m1", order_index: 4, mate: { type: "lock" } }],
    } as unknown as EvaluateAssemblyRequest;
    const preview = {
      designation: "ISO 4762 M6 x 20",
      instance: { instance_id: "x", part_key: "fastener" },
      seat: { instance_id: "x", kind: "circle_centre", flip: false },
    } as unknown as FastenerPreview;
    const parts = [part("top", 0, PLATE)];
    const made = plan(
      parts,
      [
        ["top", 0],
        ["top", 1],
      ],
      { flip: true },
    );
    const request = fastenerPreviewRequest(
      base,
      new Map([["screw", preview]]),
      made,
      false,
    );
    expect(request.patterns).toBeUndefined();
    expect(request.instances.map((i) => i.instance_id)).toEqual([
      "top",
      previewFastenerId(0),
      previewFastenerId(1),
    ]);
    expect(request.mates?.map((m) => [m.mate_id, m.order_index])).toEqual([
      ["m1", 4],
      [previewJointId(0), 5],
      [previewJointId(1), 6],
    ]);
    expect(request.mates?.[2]?.mate).toMatchObject({
      type: "joint",
      motion: "rigid",
      a: { instance_id: "top", kind: "circle_centre", flip: true },
      b: { instance_id: previewFastenerId(1) },
    });
  });
});

describe("a stack", () => {
  const plates = [part("top", 10, PLATE), part("low", 0, PLATE)];
  const whole = { headWasher: true, far: "washer_nut" } as const;

  it("is long enough for its washers, and seats the nut on the far face", () => {
    const made = plan(plates, [["top", 0]], whole);
    // 1.6 + 20 + 1.6 + 5.2 + 1 = 29.4: M6 x 30, 1.6 mm proud.
    expect(made.needed?.reach).toBeCloseTo(29.4, 9);
    expect(made.spec.length_mm).toBe(30);
    expect(made.proud).toBeCloseTo(1.6, 9);
    expect(made.members.map((m) => [m.role, m.spec.kind, m.offset])).toEqual([
      ["screw", "socket_head_cap_screw", 1.6],
      ["head_washer", "plain_washer", 0],
      ["nut_washer", "plain_washer", 0],
      ["nut", "hex_nut", 1.6],
    ]);
    const seat = made.seats[0];
    expect([seat?.near.instanceId, seat?.near.rim.index]).toEqual(["top", 0]);
    expect([seat?.far?.instanceId, seat?.far?.rim.index]).toEqual(["low", 1]);
  });

  it("goes up a length when one full thread would not stand past the nut", () => {
    const thicker = overlay(10.5, [
      [6.6, 10.5],
      [6.6, 0],
    ]);
    const parts = [part("top", 10, thicker), part("low", 0, PLATE)];
    expect(plan(parts, [["top", 0]], whole).spec.length_mm).toBe(30);
    // 0.7 mm more grip leaves 0.9 mm: under one 1 mm pitch.
    const more = overlay(10.7, [
      [6.6, 10.7],
      [6.6, 0],
    ]);
    const made = plan(
      [part("top", 10, more), part("low", 0, PLATE)],
      [["top", 0]],
      whole,
    );
    expect(made.spec.length_mm).toBe(35);
    const short = plan(
      [part("top", 10, more), part("low", 0, PLATE)],
      [["top", 0]],
      { ...whole, length: 30 },
    );
    expect(lengthNote(short, "mm").short).toBe(true);
    expect(lengthNote(made, "mm").short).toBe(false);
  });

  it("swaps the head and the nut when flipped", () => {
    const made = plan(plates, [["top", 0]], { ...whole, flip: true });
    expect(made.flip).toBe(false);
    expect(made.seats[0]?.near.instanceId).toBe("low");
    expect(made.seats[0]?.far?.instanceId).toBe("top");
  });

  it("sinks the nut into a counterbore on the far side", () => {
    // Ø6.6 with a Ø13 recess 4 mm deep in the underside.
    const recessed = overlay(
      10,
      [
        [6.6, 10],
        [6.6, 4],
        [13, 4],
        [13, 0],
      ],
      [[4, false]],
    );
    const made = plan([part("low", 0, recessed)], [["low", 0]], {
      far: "nut",
    });
    expect(made.stack?.grip).toBeCloseTo(6, 9);
    expect(made.seats[0]?.far?.rim.index).toBe(1);
  });

  it("needs no nut in a tapped part, and says why", () => {
    const tapped = overlay(12, [
      [5, 12],
      [5, 0],
    ]);
    const parts = [
      part("top", 12, PLATE),
      part("low", 0, tapped, [{ diameter: 5, nominal: 6, pitch: 1 }]),
    ];
    const made = plan(parts, [["top", 0]], whole);
    expect(made.noNut).toBe("tapped");
    expect(made.members.map((m) => m.role)).toEqual(["screw", "head_washer"]);
    // 1.6 + 10 + one diameter = 17.6.
    expect(made.spec.length_mm).toBe(20);
    expect(lengthNote(made, "mm").text).toContain("No nut needed");
  });

  it("stays off a hole that does not come out", () => {
    const blind = overlay(20, [
      [6.6, 20],
      [6.6, 5],
    ]);
    const made = plan([part("a", 0, blind)], [["a", 0]], { far: "nut" });
    expect(made.noNut).toBe("blind");
    expect(made.withStack).toBeNull();
  });

  it("previews each member on its own side, repeated as one pattern", () => {
    const base = {
      assembly_id: "asm",
      version: 3,
      instances: [{ instance_id: "top" }, { instance_id: "low" }],
    } as unknown as EvaluateAssemblyRequest;
    const preview = {
      instance: { instance_id: "x", part_key: "fastener" },
      seat: { instance_id: "x", kind: "circle_centre", flip: false },
    } as unknown as FastenerPreview;
    const made = plan(plates, [["top", 0]], { ...whole, everyHole: true });
    const request = fastenerPreviewRequest(
      base,
      new Map(made.members.map((m) => [m.role, preview])),
      made,
      true,
    );
    expect(
      request.mates?.map(({ mate }) =>
        mate.type === "joint" ? [mate.a.instance_id, mate.offset_mm] : null,
      ),
    ).toEqual([
      ["top", 1.6],
      ["top", 0],
      ["low", 0],
      ["low", 1.6],
    ]);
    expect(request.patterns?.[0]?.pattern.seed_instance_ids).toEqual(
      [0, 1, 2, 3].map(previewFastenerId),
    );
  });

  it("fills a set of holes once when two of it are picked", () => {
    const two = {
      ...PLATE,
      edges: [...PLATE.edges, circle(20, 0, 10, 6.6), circle(20, 0, 0, 6.6)],
    } as unknown as OverlayResult;
    const parts = [part("a", 0, two)];
    const picks: [string, number][] = [
      ["a", 0],
      ["a", 2],
    ];
    expect(plan(parts, picks).seats).toHaveLength(2);
    expect(plan(parts, picks, { everyHole: true }).seats).toHaveLength(1);
  });
});

describe("withWholeStacks", () => {
  const joint = (id: string, b: string, stack: string | null) =>
    ({
      id,
      mate: {
        type: "joint",
        b: { instance_id: b },
        ...(stack === null
          ? {}
          : { fastener: { stack_id: stack, role: "screw" } }),
      },
    }) as unknown as MateResponse;
  it("adds the rest of a stack, and leaves a lone part alone", () => {
    const mates = [
      joint("1", "screw", "s"),
      joint("2", "nut", "s"),
      joint("3", "other", "t"),
      joint("4", "lone", null),
    ];
    expect(withWholeStacks(mates, ["lone", "nut"])).toEqual([
      "lone",
      "nut",
      "screw",
    ]);
    expect(withWholeStacks(mates, ["screw"], [])).toEqual(["screw"]);
  });
});
