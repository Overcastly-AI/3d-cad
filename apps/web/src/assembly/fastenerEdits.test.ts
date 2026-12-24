import { describe, expect, it } from "vitest";

import type { InstanceResponse, MateResponse } from "../api/assemblies";
import type { FastenerSpec } from "../api/fasteners";
import {
  editBody,
  formOf,
  holeUnder,
  identicalFasteners,
  partsWithout,
  placedFastener,
} from "./fastenerEdits";
import { planFastener } from "./fasteners";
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

  it("sends the far rim with a nut, and a new near rim only when turned", () => {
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
        { instance_id: "screw1", origin: null, far: { instance_id: "low" } },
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
