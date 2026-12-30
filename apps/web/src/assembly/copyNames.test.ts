import { describe, expect, it } from "vitest";

import type { InstancePlacementResult } from "../api/assemblies";
import { copyNames } from "./copyNames";
import type { NestedPart } from "./subAssemblies";

const foot = (id: string, name: string) => ({
  id,
  name,
  ref_document_id: "foot",
});
const wheel = { id: "w", name: "Wheel <1>", ref_document_id: "wheel" };
const row = (instance_id: string, more: object) =>
  ({ instance_id, ...more }) as unknown as InstancePlacementResult;
const patterned = (id: string, seed: string, index: number, more = {}) =>
  row(id, {
    pattern: { pattern_id: "p", seed_instance_id: seed, index },
    ...more,
  });

describe("copyNames", () => {
  it("names a copy by its seed and which copy it is", () => {
    const names = copyNames(
      [foot("f1", "Rubber foot <1>")],
      [
        row("f1", {}),
        patterned("c2", "f1", 2),
        row("m", { mirror: { mirror_id: "m", seed_instance_id: "f1" } }),
        row("o", {
          mirror: {
            mirror_id: "m",
            seed_instance_id: "f1",
            opposite_hand: true,
          },
        }),
      ],
    );
    expect([...names]).toEqual([
      ["c2", "Rubber foot, pattern copy 2"],
      ["m", "Rubber foot, mirror copy"],
      ["o", "Rubber foot, opposite-hand copy"],
    ]);
  });

  it("says which seed when the part is there more than once", () => {
    const names = copyNames(
      [foot("f1", "Rubber foot <1>"), foot("f2", "Rubber foot <2>")],
      [patterned("c", "f2", 1)],
    );
    expect(names.get("c")).toBe("Rubber foot <2>, pattern copy 1");
  });

  it("names the part inside a copied sub-assembly", () => {
    const names = copyNames(
      [wheel],
      [
        row("w-rim", { path: ["w", "rim"] }),
        patterned("c-rim", "w", 1, { path: ["c", "rim"] }),
      ],
      new Map([["w-rim", { name: "Rim <1>" } as unknown as NestedPart]]),
    );
    expect(names.get("c-rim")).toBe("Wheel, pattern copy 1 / Rim <1>");
  });
});
