import { describe, expect, it } from "vitest";

import type { InstanceResponse, Mate } from "../api/assemblies";
import {
  componentGroups,
  currentVersions,
  looseComponents,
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
});

describe("which components are under-constrained", () => {
  const base = part("base", "Base <1>", { grounded: true });
  const loose = (...mates: ReturnType<typeof mate>[]) =>
    [
      ...looseComponents([base, part("a", "A <1>"), part("b", "B <1>")], mates),
    ].sort();

  it("is one that nothing leads from to a grounded part", () => {
    expect(loose()).toEqual(["a", "b"]);
    expect(loose(mate("joint", "a", "b"))).toEqual(["a", "b"]);
    expect(loose(mate("joint", "base", "a"), mate("joint", "b", "a"))).toEqual(
      [],
    );
  });

  it("is one its mates cannot hold, but not one on a hinge", () => {
    expect(
      loose(mate("coincident", "base", "a"), mate("joint", "base", "b")),
    ).toEqual(["a"]);
    // Seven of six: they may repeat each other, which only the solver knows.
    expect(
      loose(
        mate("coincident", "base", "a"),
        mate("concentric", "base", "a"),
        mate("lock", "base", "b"),
      ),
    ).toEqual([]);
  });

  it("follows a joint to a part inside a sub-assembly", () => {
    expect([
      ...looseComponents(
        [base, part("wheel", "Wheel <1>")],
        [mate("joint", "base", "rim-in-wheel")],
        (id) => (id === "rim-in-wheel" ? "wheel" : id),
      ),
    ]).toEqual([]);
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
