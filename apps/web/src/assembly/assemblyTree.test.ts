import { describe, expect, it } from "vitest";

import type { InstanceResponse, Mate } from "../api/assemblies";
import {
  componentGroups,
  currentVersions,
  freedoms,
  outOfDateComponents,
} from "./assemblyTree";

function part(id: string, name: string, more: Partial<InstanceResponse> = {}) {
  return {
    id,
    name,
    assembly_id: "a1",
    created_at: "2026-12-30T00:00:00Z",
    updated_at: "2026-12-30T00:00:00Z",
    grounded: false,
    order_index: 0,
    placement: {
      position: { x: 0, y: 0, z: 0 },
      orientation: { w: 1, x: 0, y: 0, z: 0 },
    },
    ref_document_id: name.replace(/ <\d+>$/, ""),
    ref_document_kind: "part",
    ref_pinned_version: null,
    ...more,
  } as InstanceResponse;
}

const mate = (type: string, a: string, b: string, motion = "revolute") => ({
  id: `${type}:${a}:${b}`,
  mate: (type === "lock"
    ? { type, a_instance_id: a, b_instance_id: b }
    : {
        type,
        motion,
        a: { instance_id: a },
        b: { instance_id: b },
      }) as unknown as Mate,
});

describe("which components share a row", () => {
  it("is the copies of one part, in order of first use", () => {
    const { parts, fasteners } = componentGroups(
      [
        part("1", "Base <1>"),
        part("2", "Foot <1>"),
        part("3", "Housing <1>"),
        part("4", "Foot <2>"),
      ],
      () => false,
    );
    expect(parts.map((g) => [g.name, g.instances.map((i) => i.id)])).toEqual([
      ["Base", ["1"]],
      ["Foot", ["2", "4"]],
      ["Housing", ["3"]],
    ]);
    expect(fasteners).toEqual([]);
  });

  it("is nothing when identical components are not grouped", () => {
    const { parts, fasteners } = componentGroups(
      [
        part("1", "Foot <1>"),
        part("2", "M8 <1>"),
        part("3", "Foot <2>"),
        part("4", "M8 <2>"),
      ],
      ({ name }) => name.startsWith("M8"),
      undefined,
      undefined,
      false,
    );
    const ids = (groups: typeof parts) =>
      groups.map((g) => g.instances.map((i) => i.id));
    expect(ids(parts)).toEqual([["1"], ["3"]]);
    expect(ids(fasteners)).toEqual([["2"], ["4"]]);
    expect(new Set([...parts, ...fasteners].map((g) => g.key)).size).toBe(4);
  });

  it("keeps the part's own name when a copy is renamed", () => {
    const { parts } = componentGroups(
      [part("1", "Front foot"), part("2", "Foot <2>")].map((row) => ({
        ...row,
        ref_document_id: "foot",
      })),
      () => false,
      () => "Foot",
    );
    expect(parts.map((g) => [g.name, g.instances.length])).toEqual([
      ["Foot", 2],
    ]);
  });

  it("keeps two parts of one name apart, and a part from an assembly", () => {
    const { parts } = componentGroups(
      [
        part("1", "Plate <1>", { ref_document_id: "x" }),
        part("2", "Plate <2>", { ref_document_id: "y" }),
        part("3", "Plate <3>", {
          ref_document_id: "x",
          ref_document_kind: "assembly",
        }),
      ],
      () => false,
    );
    expect(parts).toHaveLength(3);
  });

  it("puts screws of one size together, whichever document each is of", () => {
    const { parts, fasteners } = componentGroups(
      [
        part("1", "ISO 4762 M6 x 20 <1>", { ref_document_id: "s1" }),
        part("2", "Base <1>"),
        part("3", "ISO 4762 M6 x 20 <2>", { ref_document_id: "s2" }),
        part("4", "ISO 4762 M6 x 25 <1>", { ref_document_id: "s3" }),
      ],
      ({ ref_document_id }) => ref_document_id.startsWith("s"),
    );
    expect(parts.map((g) => g.name)).toEqual(["Base"]);
    expect(fasteners.map((g) => [g.name, g.instances.length])).toEqual([
      ["ISO 4762 M6 x 20", 2],
      ["ISO 4762 M6 x 25", 1],
    ]);
  });

  it("keeps library screws of different materials apart, and says which", () => {
    const { fasteners } = componentGroups(
      ["s1", "s2", "s3", "s4"].map((ref_document_id, n) =>
        part(ref_document_id, `ISO 4762 M6 x ${n < 3 ? 20 : 25} <${n + 1}>`, {
          ref_document_id,
        }),
      ),
      () => true,
      undefined,
      ({ ref_document_id }) =>
        ref_document_id === "s2" ? "Brass C360" : "Steel",
    );
    expect(fasteners.map((g) => [g.name, g.instances.length])).toEqual([
      ["ISO 4762 M6 x 20, Steel", 2],
      ["ISO 4762 M6 x 20, Brass C360", 1],
      ["ISO 4762 M6 x 25", 1],
    ]);
  });
});

describe("which components can still move", () => {
  const base = part("base", "Base <1>", { grounded: true });
  const free = (
    mates: ReturnType<typeof mate>[],
    remaining: number | null = null,
    ids = ["a", "b"],
  ) =>
    Object.fromEntries(
      freedoms(
        [base, ...ids.map((id) => part(id, `${id} <1>`))],
        mates,
        remaining,
      ),
    );

  it("is every one that nothing leads from to a grounded part", () => {
    expect(free([])).toEqual({ a: 6, b: 6 });
    // Joined to each other they still go anywhere together.
    expect(free([mate("joint", "a", "b")])).toEqual({ a: 6, b: 6 });
    expect(free([mate("lock", "base", "a"), mate("lock", "b", "a")])).toEqual(
      {},
    );
  });

  it("counts a hinge, and what hangs from it", () => {
    expect(free([mate("joint", "base", "a")])).toEqual({ a: 1, b: 6 });
    expect(
      free([mate("joint", "base", "a"), mate("joint", "a", "b", "planar")]),
    ).toEqual({ a: 1, b: 4 });
    expect(
      free([mate("joint", "base", "a"), mate("joint", "a", "b", "rigid")]),
    ).toEqual({ a: 1, b: 1 });
    expect(free([mate("concentric", "base", "a")], null, ["a"])).toEqual({
      a: 2,
    });
  });

  it("takes the solver's word for mates that may repeat each other", () => {
    // A bolt in its hole: flush and concentric leave it turning.
    const bolt = [
      mate("coincident", "base", "a"),
      mate("concentric", "base", "a"),
    ];
    expect(free(bolt, 1, ["a"])).toEqual({ a: 1 });
    expect(free(bolt, 0, ["a"])).toEqual({});
    // The hinge has one of the two; the bolt has the other.
    expect(free([...bolt, mate("joint", "base", "b")], 2)).toEqual({
      a: 1,
      b: 1,
    });
    // Nothing to say how far.
    expect(free(bolt, null, ["a"])).toEqual({ a: null });
  });

  it("does not guess how a loop of joints shares its motion", () => {
    const loop = [
      mate("joint", "base", "a"),
      mate("joint", "a", "b"),
      mate("joint", "b", "base"),
    ];
    expect(free(loop, 1)).toEqual({ a: null, b: null });
    expect(free(loop, 0)).toEqual({});
  });

  it("follows a joint to a part inside a sub-assembly", () => {
    expect([
      ...freedoms(
        [base, part("wheel", "Wheel <1>")],
        [mate("joint", "base", "wheel/hub")],
        null,
        (id) => id.split("/")[0] as string,
      ),
    ]).toEqual([["wheel", 1]]);
  });
});

describe("which components are drawn from an older part", () => {
  const two = [part("1", "Foot <1>"), part("2", "Base <1>")];
  const at = (foot: string, base = "1") =>
    currentVersions(two, (i) => (i.id === "1" ? foot : base));

  it("is the ones whose part has changed since, and new ones", () => {
    expect([...outOfDateComponents(at("4"), at("5"))]).toEqual(["1"]);
    expect([...outOfDateComponents(at("4"), at("4"))]).toEqual([]);
    expect([...outOfDateComponents(new Map([["2", "1"]]), at("4"))]).toEqual([
      "1",
    ]);
  });

  it("says nothing while the parts are being read", () => {
    const reading = currentVersions(two, () => undefined);
    expect(reading).toBeNull();
    expect(outOfDateComponents(at("4"), reading).size).toBe(0);
    expect(outOfDateComponents(null, at("4")).size).toBe(0);
  });
});
