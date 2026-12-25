import { BoxGeometry } from "three";
import { describe, expect, it } from "vitest";

import { lookSurface } from "../viewport/looks/lookSurface";
import type { StoredColours } from "./usePartColours";
import { plainLooks } from "./usePartLooks";

type Tree = NonNullable<Parameters<typeof plainLooks>[1]>;

/** What an edit of the assembly hands back for a part it did not change. */
const read = (color?: string) =>
  plainLooks(
    {
      appearances:
        color === undefined
          ? []
          : [{ base_feature_id: "e", finish: "custom", color }],
      faceAppearances: [],
      materials: { default_material: "steel_1018", bodies: [] },
    } as StoredColours,
    {
      features: [
        {
          id: "e",
          name: "Extrude1",
          feature: {
            type: "extrude",
            version: 1,
            params: { operation: "add", merge: true },
          },
        },
      ],
    } as unknown as Tree,
  );

describe("a one-body part's looks in an assembly", () => {
  it("are the same object after an edit that changed nothing", () => {
    const mesh = new BoxGeometry(10, 10, 10);
    const first = read();
    expect(first?.looks).toMatchObject({
      kind: "whole",
      body: { look: { look: "steel_machined" } },
    });
    const drawn = lookSurface(mesh, first!.looks);
    for (let edit = 0; edit < 20; edit += 1) {
      expect(lookSurface(mesh, read()!.looks)).toBe(drawn);
    }
  });

  it("change with the part's color", () => {
    const red = read("#c00000");
    expect(red).not.toBe(read());
    expect(read("#c00000")).toBe(red);
  });
});
