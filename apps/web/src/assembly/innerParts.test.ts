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
    // A copy a pattern inside the wheel made, and one of this assembly's own.
    row("o-copy", ["bike", "wheel", "copy"]),
    row("o-far", ["copy-of-bike", "frame"], { pattern: {} }),
    row("stand", []),
  ],
} as unknown as EvaluateAssemblyResult);

describe("innerParts", () => {
  it("lists a level at a time, each with where it lives", () => {
    expect(inner.of(["bike"]).map(({ name, kind }) => [name, kind])).toEqual([
      ["Frame <1>", "part"],
      ["Wheel <2>", "sub-assembly"],
    ]);
    const [rim, nut] = inner.of(["bike", "wheel"]);
    expect(rim).toMatchObject({
      name: "Rim <1>",
      documentId: "rim",
      componentId: "bike",
      owner: {
        documentId: "doc-wheel",
        name: "Wheel",
        fullName: "Bike <1> / Wheel <2>",
      },
    });
    expect(nut?.kind).toBe("fastener");
    expect(inner.of(["stand"])).toEqual([]);
  });

  it("goes from a row to what is drawn for it, and back", () => {
    expect(inner.drawn(["bike", "wheel"])).toEqual([
      "o-rim",
      "o-nut",
      "o-copy",
    ]);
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

describe("showing and hiding inside a component", () => {
  const bike = { id: "bike", parts: inner.drawn(["bike"]) };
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
      open: none,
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
