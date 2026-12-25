import { beforeEach, describe, expect, it, vi } from "vitest";

import { useLastCommandStore } from "../../shortcuts/lastCommand";
import { DATUM_ORIGIN_ID } from "../../sketch/datum";
import { lendSelection } from "../../sketch/menuSelection";
import type { SketchSubject } from "../../sketch/menuSubject";
import type { SketchPick } from "../../sketch/pick";
import { sketchCommands } from "../../sketch/sketchCommands";
import { useSketchStore } from "../../sketch/store";
import type { SketchEntity } from "../../sketch/tools";
import { sketchMenu } from "./sketchMenu";
import type { PartMenu } from "./viewportMenu";

const line = (id: string, x1: number, y1: number, x2: number, y2: number) =>
  ({
    id,
    kind: "line",
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
  }) as SketchEntity;
const circle = (id: string, x: number, radius: number) =>
  ({ id, kind: "circle", center: { x, y: 60 }, radius }) as SketchEntity;

const ENTITIES: SketchEntity[] = [
  line("flat", 5, 10, 45, 11),
  line("slope", 5, 20, 45, 40),
  circle("ring", 20, 8),
  circle("disc", 60, 5),
  { id: "dot", kind: "point", position: { x: 80, y: 20 } } as SketchEntity,
];

const whole = (id: string): SketchPick => ({ kind: "entity", id });
const end = (entity: string): SketchPick => ({
  kind: "point",
  entity,
  point: "end",
});
/** A drawn point, as a click on it picks it. */
const DOT: SketchPick = { kind: "point", entity: "dot", point: "position" };
const store = () => useSketchStore.getState();

function open(
  subject: SketchSubject,
  { markText = null }: { markText?: string | null } = {},
): PartMenu {
  lendSelection(subject);
  return sketchMenu({
    subject,
    state: store(),
    commands: sketchCommands({
      hasSelection: store().selection.length > 0,
      canUndo: false,
      canRedo: false,
      finish: () => {},
    }),
    last: useLastCommandStore.getState().sketch,
    markText,
    fit: vi.fn(),
  });
}
const on = (...picks: SketchPick[]): PartMenu =>
  open({ kind: "picks", picks, at: { x: 25, y: 10 } });

const items = (menu: PartMenu) => menu.sections.flatMap((s) => [...s.items]);
const labels = (menu: PartMenu) => items(menu).map((item) => item.label);
const find = (menu: PartMenu, label: string) =>
  items(menu)
    .flatMap((item) => [item, ...(item.submenu ?? [])])
    .find((item) => item.label === label);

beforeEach(() => {
  store().exit();
  store().begin();
  store().choosePlane("XY");
  useSketchStore.setState({
    entities: ENTITIES,
    constraints: [],
    selection: [],
    selectedConstraint: null,
  });
  useLastCommandStore.setState({ sketch: null });
});

describe("the constraints offered are the ones that apply", () => {
  it.each<[string, SketchPick[], string, string[]]>([
    [
      "one line",
      [whole("flat")],
      "Line",
      ["Dimension", "Horizontal", "Vertical", "Construction", "Trim", "Offset"],
    ],
    ["one circle", [whole("ring")], "Circle", ["Dimension", "Construction"]],
    [
      "two lines",
      [whole("flat"), whole("slope")],
      "2 lines",
      ["Parallel", "Perpendicular", "Equal", "Collinear", "Angle"],
    ],
    [
      "a line and a circle",
      [whole("flat"), whole("ring")],
      "1 line, 1 circle",
      ["Tangent", "Construction"],
    ],
    [
      "two circles",
      [whole("ring"), whole("disc")],
      "2 circles",
      ["Concentric", "Equal", "Tangent"],
    ],
    [
      "a point and a line",
      [end("slope"), whole("flat")],
      "1 point, 1 line",
      // No Coincident: the sketcher joins points, and has no point-on-line.
      ["Midpoint", "Dimension"],
    ],
    [
      "two points",
      [end("slope"), end("flat")],
      "2 points",
      ["Coincident", "Dimension"],
    ],
    [
      "two points and a line",
      [DOT, end("flat"), whole("slope")],
      "2 points, 1 line",
      ["Symmetric"],
    ],
  ])("%s", (_name, picks, heading, first) => {
    const menu = on(...picks);
    expect(menu.heading?.label).toBe(heading);
    expect(labels(menu).slice(0, first.length)).toEqual(first);
    expect(items(menu).length).toBeLessThanOrEqual(10);
  });

  it("no Dimension on a line and a circle: it would size only the line", () => {
    expect(find(on(whole("flat"), whole("ring")), "Dimension")).toBeUndefined();
  });

  it("never leaves out a constraint that applies: the rest are in More", () => {
    expect(find(on(whole("ring")), "Radius")).toBeDefined();
    expect(find(on(whole("flat"), whole("slope")), "Horizontal")).toBeDefined();
  });

  it("every row offered changes the sketch or starts something", () => {
    const picks = [whole("flat"), whole("slope")];
    for (const label of ["Parallel", "Equal", "Collinear", "Angle"]) {
      const row = find(on(...picks), label);
      const before = store();
      row?.onSelect();
      expect([
        store().constraints !== before.constraints,
        store().dimensionEdit !== null,
      ]).toContain(true);
      store().cancelDimension();
      useSketchStore.setState({ constraints: [], entities: ENTITIES });
    }
  });

  it("one that is already there stays gray and says so", () => {
    on(whole("flat"));
    store().applyConstraint("horizontal");
    const row = find(on(whole("flat")), "Horizontal");
    expect(row).toMatchObject({
      disabled: true,
      disabledReason: "Already horizontal",
    });
  });
});

describe("what else a thing offers", () => {
  it("Delete is last, and only for what can be deleted", () => {
    expect(labels(on(whole("flat"))).at(-1)).toBe("Delete");
    // The end of a line is not a thing of its own.
    expect(find(on(end("flat")), "Delete")).toBeUndefined();
    expect(find(on(DOT), "Delete")).toBeDefined();
  });

  it("shows a letter only when it does that right now", () => {
    const menu = on(whole("flat"));
    expect(find(menu, "Horizontal")?.shortcut).toBe("H");
    expect(find(menu, "Construction")?.shortcut).toBe("N");
    // J and F are Trim and Offset only with nothing selected.
    expect(find(menu, "Trim")?.shortcut).toBeUndefined();
    expect(find(menu, "Offset")?.shortcut).toBeUndefined();
    expect(find(open({ kind: "empty" }), "Line")?.shortcut).toBe("L");
  });

  it("names the way back from construction", () => {
    find(on(whole("flat")), "Construction")?.onSelect();
    expect(find(on(whole("flat")), "Construction")).toBeUndefined();
    find(on(whole("flat")), "Normal geometry")?.onSelect();
    expect(store().entities[0]?.construction).toBe(false);
  });

  it("starts a line on the point, tied to it", () => {
    find(on(DOT), "Line from here")?.onSelect();
    expect(store().tool).toBe("line");
    expect(store().pending).toEqual([{ x: 80, y: 20 }]);
    store().placeAt({ x: 90, y: 47 });
    expect(store().constraints.map((c) => c.kind)).toContain("coincident");
  });

  it("the origin takes no edits", () => {
    const menu = on(whole(DATUM_ORIGIN_ID));
    expect(menu.heading?.label).toBe("Origin");
    expect(find(menu, "Delete")).toBeUndefined();
    expect(find(menu, "Fix")).toBeUndefined();
  });
});

describe("a dimension and a constraint mark", () => {
  const dimensioned = (driving: boolean | null = null) =>
    useSketchStore.setState({
      constraints: [
        { kind: "distance", entity: "flat", value_mm: 40, driving },
        { kind: "horizontal", entity: "flat" },
      ] as never,
    });

  it("edits, switches and deletes the dimension", () => {
    dimensioned();
    const menu = open({ kind: "constraint", index: 0 }, { markText: "40" });
    expect(menu.heading).toMatchObject({ label: "40" });
    expect(labels(menu)).toEqual(["Edit value", "Make driven", "Delete"]);
    find(menu, "Edit value")?.onSelect();
    expect(store().dimensionEdit?.constraintIndex).toBe(0);
    store().cancelDimension();

    find(menu, "Make driven")?.onSelect();
    expect(store().constraints[0]).toMatchObject({ driving: false });
    const driven = open({ kind: "constraint", index: 0 });
    find(driven, "Make driving")?.onSelect();
    expect(store().constraints[0]).toMatchObject({
      driving: null,
      value_mm: 40,
    });
    find(menu, "Delete")?.onSelect();
    expect(store().constraints.map((c) => c.kind)).toEqual(["horizontal"]);
  });

  it("a mark is named, and can be deleted", () => {
    dimensioned();
    const menu = open({ kind: "constraint", index: 1 }, { markText: "H" });
    expect(menu.heading?.label).toBe("Horizontal");
    expect(labels(menu)).toEqual(["Delete"]);
  });
});

describe("empty space", () => {
  it("lists the map's rows, and not the tool in hand", () => {
    const menu = open({ kind: "empty" });
    expect(labels(menu)).toEqual([
      "Save sketch",
      "Line",
      "Rectangle",
      "Circle",
      "Dimension",
      "Trim",
      "Fit",
      "Turn grid snap off",
    ]);
    store().setTool("circle");
    expect(find(open({ kind: "empty" }), "Circle")).toBeUndefined();
  });

  it("Finish needs something drawn", () => {
    useSketchStore.setState({ entities: [] });
    expect(find(open({ kind: "empty" }), "Save sketch")).toMatchObject({
      disabled: true,
      disabledReason: "Nothing drawn yet",
    });
  });
});

describe("Repeat", () => {
  it("moves the command's own row to the top", () => {
    on(whole("flat"), whole("slope"));
    store().applyConstraint("equal");
    const menu = on(whole("ring"), whole("disc"));
    expect(labels(menu)[0]).toBe("Repeat Equal");
    expect(labels(menu)).not.toContain("Equal");
  });

  it("is offered only where the command can start", () => {
    on(whole("flat"), whole("slope"));
    store().applyConstraint("parallel");
    expect(labels(on(whole("ring"), whole("disc")))[0]).toBe("Concentric");
    expect(labels(open({ kind: "empty" }))[0]).toBe("Save sketch");
  });

  it("brings a tool back, but not the one in hand", () => {
    store().setTool("circle");
    expect(labels(on(whole("flat")))[0]).toBe("Dimension");
    store().setTool("select");
    const menu = on(whole("flat"));
    expect(labels(menu)[0]).toBe("Repeat Circle");
    items(menu)[0]?.onSelect();
    expect(store().tool).toBe("circle");
  });
});
