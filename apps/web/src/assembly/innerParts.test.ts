import { describe, expect, it } from "vitest";

import type {
  EvaluateAssemblyResult,
  EvaluatedInstance,
} from "../api/assemblies";
import {
  EMPTY_VISIBILITY,
  insideMode,
  visibilityModeOf,
  withInsideMode,
} from "../viewport/instanceVisibility";
import { innerMenu } from "./assemblyMenus";
import { uuid5 } from "../lib/uuid5";
import { innerParts } from "./innerParts";

const leaf = (id: string, name: string) =>
  ({ instance_id: id, name, part_key: `${id}@tip` }) as EvaluatedInstance;
const sub = (id: string, name: string, instances: EvaluatedInstance[]) =>
  ({
    ...leaf(id, name),
    sub_assembly: { assembly_id: `doc-${id}`, instances },
  }) as unknown as EvaluatedInstance;

const REQUEST = {
  instances: [
    sub("bike", "Bike <1>", [
      leaf("frame", "Frame <1>"),
      sub("wheel", "Wheel <2>", [
        leaf("rim", "Rim <1>"),
        { ...leaf("nut", "Nut <1>"), fastener: {} } as EvaluatedInstance,
      ]),
    ]),
    leaf("stand", "Stand <1>"),
  ],
};
const row = (instance_id: string, path: string[], more = {}) => ({
  instance_id,
  path,
  ...more,
});
const inner = innerParts(REQUEST, {
  instances: [
    row("o-frame", ["bike", "frame"]),
    row("o-rim", ["bike", "wheel", "rim"]),
    row("o-nut", ["bike", "wheel", "nut"]),
    // One the request has no row for, and a copy this assembly made.
    row("o-copy", ["bike", "wheel", "not-known"]),
    row("o-far", ["copy-of-bike", "frame"], { pattern: {} }),
    row("stand", []),
  ],
} as unknown as EvaluateAssemblyResult);

const wheelOf = (from: typeof inner) => {
  const wheel = from.rows(["bike"])[1];
  if (wheel === undefined) throw new Error("no wheel");
  return wheel;
};

describe("innerParts", () => {
  it("lists a level at a time, each with where it lives", () => {
    expect(inner.rows(["bike"]).map(({ name, kind }) => [name, kind])).toEqual([
      ["Frame <1>", "part"],
      ["Wheel <2>", "sub-assembly"],
    ]);
    const [rim, nuts] = inner.rows(["bike", "wheel"]);
    expect(rim).toMatchObject({
      name: "Rim <1>",
      label: "Rim",
      documentId: "rim",
      componentId: "bike",
      owner: {
        documentId: "doc-wheel",
        name: "Wheel",
        fullName: "Bike <1> / Wheel <2>",
      },
    });
    expect(nuts?.name).toBe("Fasteners");
    expect(nuts?.is === "set" && nuts.parts[0]?.kind).toBe("fastener");
    expect(inner.rows(["stand"])).toEqual([]);
  });

  it("goes from a row to what is drawn for it, and back", () => {
    expect(inner.drawn(wheelOf(inner))).toEqual(["o-rim", "o-nut", "o-copy"]);
    const rim = inner.drawnAs("o-rim");
    expect(inner.at(rim?.key ?? null)).toEqual(rim);
    expect(inner.drawnAs("o-copy")).toBeNull();
    expect(inner.at("inner:bike/gone")).toBeNull();
    expect(inner.at("mate:1")).toBeNull();
  });

  it("names the smallest one that is exactly what is shown", () => {
    const wheel = ["o-rim", "o-nut", "o-copy"];
    expect(inner.holding("bike", wheel)?.name).toBe("Wheel <2>");
    expect(inner.holding("bike", ["o-rim"])?.name).toBe("Rim <1>");
    expect(inner.holding("bike", ["o-rim", "o-nut"])).toBeNull();
  });
});

describe("a level with several of a part, a pattern and a mirror", () => {
  const PATTERN = "11111111-1111-4111-8111-111111111111";
  const MIRROR = "22222222-2222-4222-8222-222222222222";
  const HUB = "33333333-3333-4333-8333-333333333333";
  const foot = (id: string, n: number) =>
    ({ ...leaf(id, `Foot <${n}>`), part_key: "foot@tip" }) as EvaluatedInstance;
  const screw = (id: string, material: string) =>
    ({
      ...leaf(id, "M6 x 20 <1>"),
      fastener: {},
      materials: { default_material: material, bodies: [] },
    }) as unknown as EvaluatedInstance;
  const cart = sub("cart", "Cart <1>", [
    foot("f1", 1),
    foot("f2", 2),
    sub(HUB, "Hub <1>", [leaf("axle", "Axle <1>")]),
    screw("s1", "steel"),
    screw("s2", "brass"),
  ]);
  Object.assign(cart.sub_assembly as object, {
    patterns: [
      {
        pattern_id: PATTERN,
        order_index: 0,
        pattern: { type: "linear", seed_instance_ids: [HUB] },
      },
    ],
    mirrors: [
      {
        mirror_id: MIRROR,
        order_index: 0,
        mirror: { seed_instance_ids: ["f1"], opposite_hand_instance_ids: [] },
      },
    ],
  });
  const copy1 = uuid5(PATTERN, `${HUB}/1`);
  const copy2 = uuid5(PATTERN, `${HUB}/2`);
  const twin = uuid5(MIRROR, "f1/mirror");
  const at = innerParts({ instances: [cart] }, {
    instances: [
      row("o-f1", ["cart", "f1"]),
      row("o-f2", ["cart", "f2"]),
      row("o-axle", ["cart", HUB, "axle"]),
      row("o-axle-1", ["cart", copy1, "axle"]),
      row("o-axle-2", ["cart", copy2, "axle"]),
      row("o-twin", ["cart", twin]),
    ],
  } as unknown as EvaluateAssemblyResult);

  it("shares rows as the assembly's own tree does", () => {
    const rows = at.rows(["cart"]);
    expect(
      rows.map((r) => [r.name, r.kind, r.is === "set" ? r.parts.length : 1]),
    ).toEqual([
      ["Foot", "copies", 2],
      ["Hub <1>", "sub-assembly", 1],
      ["Fasteners", "fasteners", 2],
      ["Linear pattern 1", "pattern", 2],
      ["Mirror 1", "mirror", 1],
    ]);
    const fasteners = rows[2];
    expect(
      fasteners?.is === "set" &&
        fasteners.rows.map((r) => r.is === "part" && r.label),
    ).toEqual(["M6 x 20, steel", "M6 x 20, brass"]);
    for (const row of rows) expect(at.at(row.key)).toEqual(row);
  });

  it("gives each its own numbered row when identical ones are not grouped", () => {
    const apart = innerParts(
      { instances: [cart] },
      undefined,
      undefined,
      false,
    );
    expect(
      apart
        .rows(["cart"])
        .map((r) => [r.is === "part" ? r.label : r.name, r.kind]),
    ).toEqual([
      ["Foot <1>", "part"],
      ["Foot <2>", "part"],
      ["Hub", "sub-assembly"],
      ["Fasteners", "fasteners"],
    ]);
  });

  it("finds a copy, and what is inside a copied sub-assembly", () => {
    expect(at.drawnAs("o-twin")).toMatchObject({
      name: "Foot <1>, mirror copy",
      copy: true,
    });
    const axle = at.drawnAs("o-axle-2");
    expect(axle?.owner).toEqual({
      documentId: `doc-${HUB}`,
      name: "Hub",
      fullName: "Cart <1> / Hub <1>, copy 2",
    });
    if (axle === null) throw new Error("no axle");
    expect(at.holders(axle).map((key) => at.at(key)?.name)).toEqual([
      "Linear pattern 1",
      "Hub <1>, copy 2",
    ]);
    expect(at.uses(axle, "axle")).toBe(true);
  });

  it("names a whole row when that is what is shown", () => {
    expect(at.holding("cart", ["o-f1", "o-f2"])?.name).toBe("Foot");
    expect(at.holding("cart", ["o-axle-1", "o-axle-2"])?.name).toBe(
      "Linear pattern 1",
    );
    expect(at.holding("cart", ["o-axle-1"])?.name).toBe("Axle <1>");
  });
});

describe("showing and hiding inside a component", () => {
  const bike = { id: "bike", parts: inner.drawn("bike") };
  const modes = (state: Parameters<typeof insideMode>[0]) =>
    bike.parts.map((id) => insideMode(state, "bike", id));

  it("hides one, and the component itself with the last", () => {
    let state = withInsideMode(EMPTY_VISIBILITY, bike, ["o-rim"], "hidden");
    expect(modes(state)).toEqual(["solid", "hidden", "solid", "solid"]);
    expect(visibilityModeOf(state, "bike")).toBe("solid");
    state = withInsideMode(state, bike, bike.parts, "hidden");
    expect(visibilityModeOf(state, "bike")).toBe("hidden");
  });

  it("shows one of a hidden component and nothing else of it", () => {
    const hidden = { bike: { hidden: true, ghost: false } };
    const state = withInsideMode(hidden, bike, ["o-rim"], "show");
    expect(modes(state)).toEqual(["hidden", "solid", "hidden", "hidden"]);
  });

  it("makes one solid in a see-through component", () => {
    const ghost = { bike: { hidden: false, ghost: true } };
    const state = withInsideMode(ghost, bike, ["o-rim"], "solid");
    expect(modes(state)).toEqual(["ghost", "solid", "ghost", "ghost"]);
  });
});

describe("innerMenu", () => {
  it("offers what can be done here and says where the rest is", () => {
    const rim = inner.drawnAs("o-rim");
    if (rim === null) throw new Error("no rim");
    const none = () => {};
    const menu = innerMenu(rim, "solid", {
      open: { kind: "part", run: none },
      select: null,
      editInPlace: none,
      openOwner: none,
      toggleVisibility: none,
      isolate: none,
      setVisibility: none,
    });
    expect(menu.note?.text).toBe(
      "Remove it, ground it or change its joints in Wheel.",
    );
    expect(
      menu.sections.flatMap(({ items }) => items.map((i) => i.label)),
    ).toEqual([
      "Edit in place",
      "Open part",
      "Open Wheel",
      "Hide",
      "Isolate",
      "Ghost",
    ]);
  });
});
