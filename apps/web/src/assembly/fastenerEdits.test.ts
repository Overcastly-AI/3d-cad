import { describe, expect, it } from "vitest";

import type { InstanceResponse, MateResponse } from "../api/assemblies";
import type { OverlayResult } from "../api/measure";
import type { FastenerSpec } from "../api/fasteners";
import {
  editBody,
  editProblem,
  formOf,
  holeUnder,
  identicalFasteners,
  partsWithout,
  placedFastener,
  placedHoles,
  type PlacedFastener,
} from "./fastenerEdits";
import { type FastenerForm, planFastener, type StackPart } from "./fasteners";
import { at, CATALOG, overlay, part, PLATE } from "./fastenerFixture";

const CAP: FastenerSpec = {
  kind: "socket_head_cap_screw",
  size: "m6",
  length_mm: 30,
};
const trees = new Map<string, { fastener: never }>(
  Object.entries({
    cap: CAP,
    washer: { kind: "plain_washer", size: "m6" },
    nut: { kind: "hex_nut", size: "m6" },
  }).map(([id, spec]) => [id, { fastener: { spec } as never }]),
);
const instance = (id: string, ref: string) =>
  ({ id, name: id, ref_document_id: ref }) as unknown as InstanceResponse;
const joint = (
  b: string,
  offset: number,
  member: { stack_id: string; role: string } | null = null,
  a = "top",
) =>
  ({
    id: `on-${b}`,
    mate: {
      type: "joint",
      motion: "rigid",
      a: { instance_id: a, kind: "circle_centre", flip: false },
      b: { instance_id: b, kind: "circle_centre" },
      offset_mm: offset,
      ...(member === null ? {} : { fastener: member }),
    },
  }) as unknown as MateResponse;
const stack = (id: string) => [
  joint(`screw${id}`, 1.6, { stack_id: id, role: "screw" }),
  joint(`washer${id}`, 0, { stack_id: id, role: "head_washer" }),
  joint(`nut${id}`, 0, { stack_id: id, role: "nut" }, "low"),
];
const INSTANCES = [
  instance("top", "plate"),
  instance("low", "plate"),
  ...["1", "2"].flatMap((id) => [
    instance(`screw${id}`, "cap"),
    instance(`washer${id}`, "washer"),
    instance(`nut${id}`, "nut"),
  ]),
  instance("alone", "cap"),
];
const MATES = [...stack("1"), ...stack("2"), joint("alone", 0)];
const placed = (id: string) =>
  placedFastener(id, INSTANCES, MATES, trees as never);

describe("placedFastener", () => {
  it("opens the screw of a stack from any member of it", () => {
    for (const id of ["screw1", "washer1", "nut1"]) {
      expect(placed(id)).toMatchObject({
        instanceId: "screw1",
        spec: CAP,
        members: ["screw1", "washer1", "nut1"],
        seat: { plateId: "top", flip: false, offset: 1.6 },
      });
    }
    expect(placed("top")).toBeNull();
  });

  it("starts the dialog on what is there", () => {
    expect(formOf(placed("nut1")!)).toEqual({
      kind: "socket_head_cap_screw",
      size: "m6",
      length: 30,
      flip: false,
      headWasher: true,
      far: "nut",
      everyHole: false,
    });
  });
});

describe("identicalFasteners", () => {
  it("counts the same screw with the same washers and nut, itself first", () => {
    const like = (id: string) =>
      identicalFasteners(placed(id)!, INSTANCES, MATES, trees as never).map(
        (row) => row.instanceId,
      );
    expect(like("screw2")).toEqual(["screw2", "screw1"]);
    expect(like("alone")).toEqual(["alone"]);
  });
});

describe("the hole a placed fastener is in", () => {
  const screw = {
    ...part(
      "screw1",
      0,
      overlay(30, [
        [6, 30],
        [6, 0],
      ]),
      [],
      true,
    ),
    // Its seat is on the washer, 1.6 above the face at z = 20.
    placement: at(0, 0, 21.6),
  };
  const parts = [part("top", 10, PLATE), part("low", 0, PLATE), screw];

  it("is the rim under its seat, past its washer", () => {
    expect(holeUnder(placed("screw1")!, parts)).toMatchObject({
      instanceId: "top",
      index: 0,
    });
    const off = { ...screw, placement: at(3, 0, 21.6) };
    expect(
      holeUnder(placed("screw1")!, [parts[0]!, parts[1]!, off]),
    ).toBeNull();
  });

  it("is read without the stack itself, or a copy of it", () => {
    const copy = { ...screw, id: "copy" };
    const left = partsWithout([...parts, copy], [placed("screw1")!], (id) =>
      id === "copy" ? "screw1" : undefined,
    );
    expect(left.map((row) => row.id)).toEqual(["top", "low"]);
  });

  it("sends the near rim, and the far one only when the two change sides", () => {
    const one = placed("screw1")!;
    const hole = holeUnder(one, parts)!;
    const others = partsWithout(parts, [one], () => undefined);
    const body = (flip: boolean) => {
      const form = { ...formOf(one), length: null, flip };
      const plan = planFastener(form, [hole], others, CATALOG);
      return editBody([one], [hole], plan, flip);
    };
    expect(body(false)).toMatchObject({
      fastener: { size: "m6", length_mm: 30 },
      stack: { head_washer: true, nut: true, nut_washer: false },
      targets: [
        {
          instance_id: "screw1",
          origin: { instance_id: "top", flip: false },
          far: null,
        },
      ],
    });
    expect(body(true).targets[0]).toMatchObject({
      origin: { instance_id: "low" },
      far: { instance_id: "top" },
    });
  });

  it("leaves a fastener in no readable hole where it is", () => {
    const one = placed("alone")!;
    const form = { ...formOf(one), size: "m8" as const };
    const plan = planFastener(form, [], parts, CATALOG);
    expect(editBody([one], [null], plan, false).targets).toEqual([
      { instance_id: "alone", origin: null, far: null },
    ]);
  });
});

describe("editing several at once, or a changed hole", () => {
  /** A lone screw, or one with a nut, seated at x on `plateId`'s top face. */
  const seated = (
    id: string,
    plateId: string,
    { nut = false, flip = false, offset = 0 } = {},
  ): PlacedFastener => ({
    instanceId: id,
    spec: CAP,
    roles: new Set(nut ? ["screw", "nut"] : ["screw"]),
    members: [id],
    seat: { plateId, flip, quarterTurns: 0, offset },
  });
  const moved = (part: StackPart, x: number, z = 0): StackPart => ({
    ...part,
    placement: at(x, 0, z),
  });
  const plate = (id: string, x: number, pick: OverlayResult = PLATE) =>
    moved(part(id, 0, pick), x, 10);
  /** The screw itself, drawn with its seat on the face at `z`. */
  const screwAt = (id: string, x: number, z = 20): StackPart => ({
    ...part(id, 0, PLATE, [], true),
    rims: [],
    placement: at(x, 0, z),
  });
  const edit = (
    placed: PlacedFastener[],
    parts: StackPart[],
    change: Partial<FastenerForm>,
  ) => {
    const form = { ...formOf(placed[0]!), ...change };
    const holes = placedHoles(placed, parts);
    const others = partsWithout(parts, placed, () => undefined);
    const plan = planFastener(
      form,
      holes.filter((hole) => hole !== null),
      others,
      CATALOG,
    );
    const turn = form.flip !== (placed[0]!.seat?.flip ?? false);
    return {
      plan,
      body: editBody(placed, holes, plan, turn),
      refused: editProblem(placed, holes, plan, form, (id) => id),
    };
  };
  const BLIND = overlay(
    10,
    [
      [6.6, 10],
      [6.6, 3],
    ],
    [[3, true]],
  );

  it("names the countersink's rim as it is now", () => {
    // Opened up for M8 (17.92) since the M6 head was put in 2.24 above it.
    const csk = overlay(12, [
      [17.92, 12],
      [9, 7.54],
      [9, 0],
    ]);
    const plateOf = part("top", 0, csk);
    const one = {
      ...seated("s", "top", { offset: -2.24 }),
      spec: { ...CAP, kind: "countersunk_screw" as const },
    };
    const parts = [plateOf, screwAt("s", 0, 12 - 2.24)];
    const { body } = edit([one], parts, { size: "m8", length: null });
    expect(body.fastener).toMatchObject({
      kind: "countersunk_screw",
      size: "m8",
    });
    expect(body.targets[0]!.origin).toMatchObject({
      instance_id: "top",
      signature: { length: Math.PI * 17.92 },
    });
  });

  it("leaves a nut on its plate when only the length changes", () => {
    const one = seated("s", "top", { nut: true });
    const top = plate("top", 0);
    const low = part("low", 0, PLATE);
    for (const parts of [
      [top, low, screwAt("s", 0)],
      [top, screwAt("s", 0)],
    ]) {
      const { body, refused } = edit([one], parts, { length: 40 });
      expect(refused).toBeNull();
      expect(body.stack).toMatchObject({ nut: true });
      expect(body.targets[0]!.far).toBeNull();
    }
    // A nut it did not have goes where the hole comes out.
    const lone = seated("s", "top");
    const parts = [top, low, screwAt("s", 0)];
    const { body } = edit([lone], parts, { far: "nut" });
    expect(body.targets[0]!.far).toMatchObject({ instance_id: "low" });
  });

  it("keeps every nut when one hole reads as blind", () => {
    const placed = [
      seated("a", "top", { nut: true }),
      seated("b", "blind", { nut: true }),
    ];
    const parts = [
      plate("top", 0),
      plate("blind", 50, BLIND),
      screwAt("a", 0),
      screwAt("b", 50),
    ];
    const kept = edit(placed, parts, { length: 40 });
    expect(kept.refused).toBeNull();
    expect(kept.body.stack).toMatchObject({ nut: true });
    // What needs the far side of that hole names it.
    expect(edit(placed, parts, { length: null }).refused).toBe(
      "The far side of the hole of b in blind cannot be read, so choose a length.",
    );
    expect(edit(placed, parts, { flip: true }).refused).toContain("b in blind");
  });

  it("refuses to give nuts to several when one has no place for it", () => {
    const placed = [seated("a", "top"), seated("b", "blind")];
    const parts = [
      plate("top", 0),
      plate("blind", 50, BLIND),
      screwAt("a", 0),
      screwAt("b", 50),
    ];
    expect(edit(placed, parts, { far: "nut", length: 40 }).refused).toBe(
      "The hole of b in blind does not come out, so it has no place for a nut. Change that one by itself.",
    );
    // By itself the dialog's own note says so, and it stays a lone screw.
    const alone = edit([placed[1]!], parts, { far: "nut", length: 40 });
    expect(alone.refused).toBeNull();
    expect(alone.plan.noNut).toBe("blind");
  });

  it("never turns one round because another is", () => {
    const placed = [seated("a", "top"), seated("b", "other", { flip: true })];
    const parts = [
      plate("top", 0),
      plate("other", 50),
      screwAt("a", 0),
      screwAt("b", 50),
    ];
    const flips = (change: Partial<FastenerForm>) =>
      edit(placed, parts, change).body.targets.map((t) => t.origin?.flip);
    expect(flips({ length: 40 })).toEqual([false, true]);
    // Asked to flip, each goes to its own other side.
    expect(flips({ flip: true })).toEqual([true, false]);
    // Given nuts, the one that faced the other way has its head on that side.
    const nuts = edit(placed, parts, { far: "nut", length: 40 });
    expect(nuts.refused).toBeNull();
    expect(
      nuts.plan.seats.map(({ near, far }) => [
        near.rim.centre.z,
        far?.rim.centre.z,
      ]),
    ).toEqual([
      [10, 0],
      [0, 10],
    ]);
    // And from the turned one, the same.
    placed.reverse();
    expect(flips({ length: 40 })).toEqual([true, false]);
  });

  it("asks for a length when one of several is in no hole it can read", () => {
    const placed = [seated("a", "top"), seated("b", "gone")];
    const parts = [plate("top", 0), screwAt("a", 0), screwAt("b", 50)];
    expect(edit(placed, parts, { length: null }).refused).toContain(
      "choose a length",
    );
    expect(edit(placed, parts, { length: 40 }).refused).toBeNull();
  });
});
