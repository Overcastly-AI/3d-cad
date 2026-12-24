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
    const at = (id: string, z: number, orientation = UP) => ({
      instance_id: id,
      placement: { position: { x: 0, y: 0, z }, orientation },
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
        at("screw2", 10),
        at("nut2", -18, DOWN),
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
