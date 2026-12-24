import { describe, expect, it } from "vitest";

import type { InstanceResponse, MateResponse } from "../api/assemblies";
import type { FastenerSpec } from "../api/fasteners";
import { CATALOG } from "./fastenerFixture";
import { shortScrews } from "./fastenerReach";

const UP = { w: 1, x: 0, y: 0, z: 0 };
const DOWN = { w: 0, x: 1, y: 0, z: 0 };
const spec = (
  kind: FastenerSpec["kind"],
  length_mm?: number,
): FastenerSpec => ({
  kind,
  size: "m6",
  ...(length_mm === undefined ? {} : { length_mm }),
});
const joint = (role: "screw" | "nut", stack = "1") =>
  ({
    id: `m-${role}${stack}`,
    mate: {
      type: "joint",
      a: { instance_id: "plate" },
      b: { instance_id: `${role}${stack}` },
      fastener: { stack_id: stack, role },
    },
  }) as unknown as MateResponse;
const instance = (id: string, ref: string) =>
  ({ id, ref_document_id: ref }) as unknown as InstanceResponse;

/** A screw seated at z = 10 and its nut on the underside at `nutZ`. */
function short(
  nutZ: number,
  {
    kind = "socket_head_cap_screw" as FastenerSpec["kind"],
    nutTurn = DOWN,
    nutX = 0,
    unsolved = new Set<string>(),
  } = {},
) {
  const row = (id: string, x: number, z: number, orientation: typeof UP) => ({
    instance_id: id,
    placement: { position: { x, y: 0, z }, orientation },
  });
  const found = shortScrews(
    [joint("screw"), joint("nut")],
    [instance("screw1", "cap"), instance("nut1", "nut")],
    [row("screw1", 0, 10, UP), row("nut1", nutX, nutZ, nutTurn)],
    new Map(
      Object.entries({ cap: spec(kind, 30), nut: spec("hex_nut") }).map(
        ([id, value]) => [id, { fastener: { spec: value } as never }],
      ),
    ),
    CATALOG,
    unsolved,
  );
  return found.byInstance.get("screw1") ?? null;
}

/** Library parts at a depth along one vertical line, each on a joint. */
interface Item {
  id: string;
  z: number;
  /** A screw's length; without one it is a nut. */
  long?: number;
  /** Turned over: a nut's seat faces up as DOWN, a screw's head too. */
  turn?: typeof UP;
  x?: number;
  size?: "m6" | "m8";
  stack?: string;
  loose?: boolean;
  /** The row is the first pattern copy of this component. */
  copyOf?: string;
}
function line(rows: Item[]) {
  const items = rows.filter((row) => row.copyOf === undefined);
  const found = shortScrews(
    items.flatMap(({ id, long, stack, loose }) =>
      loose
        ? []
        : [
            {
              id: `m-${id}`,
              mate: {
                type: "joint",
                a: { instance_id: "plate" },
                b: { instance_id: id },
                ...(stack === undefined
                  ? {}
                  : {
                      fastener: {
                        stack_id: stack,
                        role: long === undefined ? "nut" : "screw",
                      },
                    }),
              },
            } as unknown as MateResponse,
          ],
    ),
    items.map(({ id }) => instance(id, id)),
    rows.map(({ id, z, x = 0, long, turn, copyOf }) => ({
      instance_id: copyOf === undefined ? id : `${id}-copy`,
      ...(copyOf === undefined
        ? {}
        : { pattern: { pattern_id: "p", seed_instance_id: copyOf, index: 1 } }),
      placement: {
        position: { x, y: 0, z },
        orientation: turn ?? (long === undefined ? DOWN : UP),
      },
    })),
    new Map(
      items.map(({ id, long, size = "m6" }) => [
        id,
        {
          fastener: {
            spec:
              long === undefined
                ? { kind: "hex_nut", size }
                : { kind: "hex_bolt", size, length_mm: long },
          } as never,
        },
      ]),
    ),
    CATALOG,
  );
  return Object.fromEntries(
    [...found.byInstance].map(([id, mm]) => [id, Math.round(mm * 1e6) / 1e6]),
  );
}

describe("which screw a nut is on", () => {
  const screw = { id: "screw", z: 0, long: 20 };

  it("is told by position, with a stack or without", () => {
    // 25 + 5.2 deep, 20 long.
    for (const stack of [undefined, "1"]) {
      const tag = stack === undefined ? {} : { stack };
      expect(
        line([
          { ...screw, ...tag },
          { id: "nut", z: -25, x: 0.2, ...tag },
        ]),
      ).toEqual({ screw: 10.2 });
    }
    expect(line([screw, { id: "nut", z: -14 }])).toEqual({});
  });

  it("is none for a nut beside it, loose, above its head or of another size", () => {
    expect(line([screw, { id: "nut", z: -25, x: 3 }])).toEqual({});
    expect(line([screw, { id: "nut", z: -25, loose: true }])).toEqual({});
    expect(line([screw, { id: "nut", z: 25 }])).toEqual({});
    expect(line([screw, { id: "nut", z: -25, size: "m8" }])).toEqual({});
    expect(
      line([
        screw,
        { id: "nut", z: -25, turn: { w: 0.8, x: 0.6, y: 0, z: 0 } },
      ]),
    ).toEqual({});
  });

  it("keeps two joints on one line apart", () => {
    const upper = [screw, { id: "nut", z: -14 }];
    // The same way round, the second below the first.
    expect(
      line([
        ...upper,
        { id: "low", z: -50, long: 20 },
        { id: "low-nut", z: -65 },
      ]),
    ).toEqual({ low: 0.2 });
    // Back to back: the second screw comes up from below.
    const up = { id: "low", z: -70, long: 20, turn: DOWN };
    expect(line([...upper, up, { id: "low-nut", z: -55, turn: UP }])).toEqual({
      low: 0.2,
    });
    // The first screw is in a thread, and the nut is the second's: nearer the
    // first, but it faces the second.
    expect(line([screw, up, { id: "low-nut", z: -30, turn: UP }])).toEqual({});
  });

  it("does not take a nut its stack gives to another screw", () => {
    expect(
      line([
        { ...screw, stack: "1" },
        { id: "far", z: 40, long: 20, stack: "2" },
        { id: "nut", z: -25, stack: "2" },
      ]),
      // Its own screw is on the same line, 65 above it.
    ).toEqual({ far: 50.2 });
  });

  it("goes by the stack where another joint's head is nearer the nut", () => {
    // Back to back: A's nut ends 35.2 down, 5.2 past its tip.
    const joints = [
      { id: "a", z: 0, long: 30, stack: "1" },
      { id: "a-nut", z: -30, stack: "1" },
      { id: "b", z: -60, long: 16, turn: DOWN, stack: "2" },
      { id: "b-nut", z: -50, turn: UP, stack: "2" },
    ];
    expect(line(joints)).toEqual({ a: 5.2 });
    // Both copied down the same line: copy goes with copy.
    expect(
      line([
        ...joints,
        ...joints.map((row) => ({ ...row, z: row.z - 100, copyOf: row.id })),
      ]),
    ).toEqual({ a: 5.2 });
  });

  it("measures a nut patterned alone against the screw it lands on", () => {
    const stack = [
      { ...screw, long: 30, stack: "1" },
      { id: "nut", z: -20, stack: "1" },
    ];
    const other = { id: "short", z: 0, x: 50, long: 20 };
    const copy = { id: "nut", z: -20, x: 50, stack: "1", copyOf: "nut" };
    expect(line([...stack, other, copy])).toEqual({ short: 5.2 });
  });

  it("leaves a nut far past the tip to whatever it is on", () => {
    // In a tapped hole, and a nut 100 farther on.
    expect(line([screw, { id: "nut", z: -100 }])).toEqual({});
    // Three diameters past the tip is the limit without a stack...
    expect(line([screw, { id: "nut", z: -38 }])).toEqual({ screw: 23.2 });
    expect(line([screw, { id: "nut", z: -38.1 }])).toEqual({});
    // ...and there is none with one.
    expect(
      line([
        { ...screw, stack: "1" },
        { id: "nut", z: -100, stack: "1" },
      ]),
    ).toEqual({ screw: 85.2 });
  });

  it("measures to the outer of two nuts, but not to one farther down", () => {
    const first = { id: "nut", z: -14 };
    expect(line([screw, first, { id: "jam", z: -19.2 }])).toEqual({
      screw: 4.4,
    });
    expect(line([screw, first, { id: "other", z: -60 }])).toEqual({});
  });
});

describe("shortScrews", () => {
  it("measures a screw to its nut's outer face, 5.2 past its seat", () => {
    // The tip is at z = -20; the nut's outer face 5.2 below its seat.
    expect(short(-14.8)).toBeNull();
    expect(short(-15.2)).toBeCloseTo(0.4, 9);
    expect(short(-30)).toBeCloseTo(15.2, 9);
    // Either way up the nut is as thick.
    expect(short(-20.4, { nutTurn: UP })).toBeCloseTo(0.4, 9);
  });

  it("measures a countersunk screw from the top of its head", () => {
    expect(short(-15.2, { kind: "countersunk_screw" })).toBeCloseTo(0.4, 9);
  });

  it("says nothing of a nut that is elsewhere or did not solve", () => {
    expect(short(-30, { nutX: 5 })).toBeNull();
    expect(short(-30, { unsolved: new Set(["m-nut1"]) })).toBeNull();
  });

  it("gives the parts list the worst of each part", () => {
    const at = (id: string, z: number, orientation = UP, x = 0) => ({
      instance_id: id,
      placement: { position: { x, y: 0, z }, orientation },
    });
    const found = shortScrews(
      ["1", "2"].flatMap((s) => [joint("screw", s), joint("nut", s)]),
      ["1", "2"].flatMap((s) => [
        instance(`screw${s}`, "cap"),
        instance(`nut${s}`, "nut"),
      ]),
      [
        at("screw1", 10),
        at("nut1", -16, DOWN),
        at("screw2", 10, UP, 50),
        at("nut2", -18, DOWN, 50),
      ],
      new Map(
        Object.entries({
          cap: spec("hex_bolt", 30),
          nut: spec("hex_nut"),
        }).map(([id, value]) => [id, { fastener: { spec: value } as never }]),
      ),
      CATALOG,
    );
    expect(found.byInstance.size).toBe(2);
    expect(found.byDocument.get("cap")).toBeCloseTo(3.2, 9);
  });
});
