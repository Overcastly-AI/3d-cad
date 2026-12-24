import { describe, expect, it } from "vitest";

import { misfitNote } from "../components/FastenerPanel";
import { coneUnder, recessWidth } from "./fastenerRecess";
import { memberOffset, readRims, type Rim } from "./fasteners";
import { overlay, part, PLATE, plan } from "./fastenerFixture";

/** A 10 mm plate, Ø6.6 through, countersunk `d` wide at `angle` on top. */
const countersunk = (d: number, angle = 90, bore = 6.6) => {
  const depth = (d - bore) / 2 / Math.tan((angle / 2) * (Math.PI / 180));
  return overlay(10, [
    [d, 10],
    [bore, 10 - depth],
    [bore, 0],
  ]);
};
/** The same plate with a counterbore `d` wide and 6.5 deep. */
const counterbored = (d: number) =>
  overlay(
    10,
    [
      [d, 10],
      [d, 3.5],
      [6.6, 3.5],
      [6.6, 0],
    ],
    [[3.5, true]],
  );
const rimsOf = (o: ReturnType<typeof overlay>) => readRims(o) as Rim[];

describe("the hole behind an outer rim", () => {
  it("reads the bore, and the cone's angle", () => {
    const rims = rimsOf(countersunk(13.44, 82));
    const cone = coneUnder(rims, rims[0] as Rim);
    expect(cone?.bore.diameter).toBeCloseTo(6.6, 9);
    expect(cone?.angle).toBeCloseTo(82, 6);
  });

  it("sees no cone in a plain hole, a counterbore or a blind hole", () => {
    for (const o of [PLATE, counterbored(11), overlay(10, [[6.6, 10]])]) {
      const rims = rimsOf(o);
      expect(coneUnder(rims, rims[0] as Rim)).toBeNull();
    }
  });

  it("sizes the screw by the bore of a chamfered hole", () => {
    // Ø9 at the rim alone would read as M8's clearance hole.
    const made = plan([part("a", 0, countersunk(9))], [["a", 0]]);
    expect(made.readings[0]?.bore).toBeCloseTo(6.6, 9);
    expect(made.spec.size).toBe("m6");
    // Broken edge, not a countersink: the head stays a cap screw's.
    expect(made.spec.kind).toBe("socket_head_cap_screw");
    expect(made.misfits).toEqual([]);
  });

  it("finds the bore of a counterbore whose floor is chamfered", () => {
    const both = overlay(
      20,
      [
        [11, 20],
        [11, 13],
        [7.6, 13],
        [6.6, 12.5],
        [6.6, 0],
      ],
      [[13, true]],
    );
    const made = plan([part("a", 0, both)], [["a", 0]]);
    expect(made.spec.size).toBe("m6");
    expect(made.readings[0]?.seat.index).toBe(2);
  });
});

describe("a countersunk hole", () => {
  it("takes a countersunk screw, flush, from either of its rims", () => {
    for (const pick of [0, 1]) {
      const made = plan([part("a", 0, countersunk(13.44))], [["a", pick]]);
      expect(made.spec.kind).toBe("countersunk_screw");
      expect(made.readings[0]?.seat.index).toBe(0);
      expect(made.members[0]?.offset).toBeCloseTo(0, 9);
      expect(made.misfits).toEqual([]);
      // Measured from the top of the head: 10 + 5.2 + 1 = 16.2.
      expect(made.needed?.reach).toBeCloseTo(16.2, 9);
      expect(made.spec.length_mm).toBe(20);
    }
  });

  it("keeps the type the user chose, and puts no washer under the cone", () => {
    const parts = [part("a", 0, countersunk(13.44))];
    const form = { headWasher: true, far: "nut" } as const;
    const made = plan(parts, [["a", 0]], form);
    expect(made.withStack).toEqual({
      head_washer: false,
      nut: true,
      nut_washer: false,
    });
    const cap = plan(parts, [["a", 0]], { kind: "socket_head_cap_screw" });
    expect(cap.spec.kind).toBe("socket_head_cap_screw");
    expect(cap.misfits).toEqual([
      { why: "falls_in", part: "head", width: 10, rim: expect.closeTo(13.44) },
    ]);
    expect(misfitNote(cap.misfits[0]!, "mm")).toMatch(/no face to sit on/);
  });

  it("says how far the head stands off when the countersink is narrow", () => {
    const made = plan([part("a", 0, countersunk(12.44))], [["a", 0]]);
    expect(made.members[0]?.offset).toBeCloseTo(0.5, 9);
    expect(made.misfits).toEqual([
      { why: "proud", proud: expect.closeTo(0.5) },
    ]);
    expect(made.needed?.reach).toBeCloseTo(16.7, 9);
  });

  it("goes below the face of a wide one", () => {
    const made = plan([part("a", 0, countersunk(14.44))], [["a", 0]]);
    expect(made.members[0]?.offset).toBeCloseTo(-0.5, 9);
    expect(made.misfits).toEqual([]);
  });

  it("seats each head by its own countersink", () => {
    const parts = [
      part("a", 0, countersunk(13.44)),
      { ...part("b", 0, countersunk(12.44)), id: "b" },
    ];
    const made = plan(parts, [
      ["a", 0],
      ["b", 0],
    ]);
    const screw = made.members[0]!;
    const offsets = made.seats.map((seat) => memberOffset(made, screw, seat));
    expect(offsets[0]).toBeCloseTo(0, 9);
    expect(offsets[1]).toBeCloseTo(0.5, 9);
  });

  it("warns of another angle, and of no countersink at all", () => {
    const kind = "countersunk_screw" as const;
    const steep = plan([part("a", 0, countersunk(13.44, 120))], [["a", 0]]);
    expect(steep.spec.kind).toBe("socket_head_cap_screw");
    const wrong = plan([part("a", 0, countersunk(13.44, 120))], [["a", 0]], {
      kind,
    });
    expect(wrong.misfits[0]).toMatchObject({ why: "angle", head: 90 });
    const flat = plan([part("a", 0, PLATE)], [["a", 0]], { kind });
    expect(flat.misfits[0]).toMatchObject({ why: "no_countersink" });
  });
});

describe("a counterbore", () => {
  it("takes a cap screw on its floor, and is wide enough or not", () => {
    const roomy = plan([part("a", 0, counterbored(11))], [["a", 0]]);
    expect(roomy.spec.kind).toBe("socket_head_cap_screw");
    expect(roomy.readings[0]?.seat.index).toBe(2);
    expect(roomy.misfits).toEqual([]);
    // Its washer is wider than its head.
    const washer = plan([part("a", 0, counterbored(11))], [["a", 0]], {
      headWasher: true,
    });
    expect(washer.misfits).toEqual([
      {
        why: "recess",
        part: "washer",
        width: 12,
        recess: expect.closeTo(11),
      },
    ]);
    const tight = plan([part("a", 0, counterbored(9))], [["a", 0]]);
    expect(tight.misfits[0]).toMatchObject({ why: "recess", part: "head" });
  });

  it("does not take a round boss for one", () => {
    // Ø9 boss, 5 high, on the plate: its edge falls away behind the seat.
    const boss = rimsOf(
      overlay(15, [
        [6.6, 15],
        [9, 15],
        [9, 10],
        [6.6, 0],
      ]),
    );
    expect(recessWidth(boss, boss[0] as Rim)).toBeNull();
  });
});
