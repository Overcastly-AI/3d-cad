import { beforeEach, describe, expect, it, vi } from "vitest";

import { useCommandActionStore } from "../../features/commandActions";
import { useEdgePickStore } from "../../features/edgePickStore";
import { useMeasureStore } from "../../measure/store";
import {
  commandEntries,
  PART_COMMANDS,
  viewActions,
} from "../../shortcuts/commands";
import type { SketchPick } from "../../sketch/pick";
import { useSketchStore } from "../../sketch/store";
import {
  editorMenu,
  measureMenu,
  planePickMenu,
  sketchCommandMenu,
} from "./commandMenu";
import type { PartMenu } from "./viewportMenu";

const VIEWS = commandEntries(PART_COMMANDS, viewActions());
const items = (menu: PartMenu | null) =>
  menu?.sections.flatMap((section) => [...section.items]) ?? [];
const labels = (menu: PartMenu | null) => items(menu).map((item) => item.label);
const find = (menu: PartMenu | null, label: string) =>
  items(menu).find((item) => item.label === label);

const store = () => useSketchStore.getState();
const sketching = () => sketchCommandMenu(store(), vi.fn());
const click = (x: number, y: number) =>
  store().placeAt(
    store().aim({ x, y }, 1, { suppressed: false, axisLock: false }),
  );

describe("a feature's editor", () => {
  const open = (escCancels = true) =>
    editorMenu({
      label: "Fillet",
      commands: VIEWS,
      cancel: vi.fn(),
      escCancels,
    });

  beforeEach(() => {
    useEdgePickStore.setState({ active: true, picked: [] });
    useCommandActionStore.setState({ okReady: false });
  });

  it("has OK gray until the command can run", () => {
    expect(labels(open())).toEqual(["OK", "Cancel", "Fit"]);
    expect(find(open(), "OK")).toMatchObject({ disabled: true });
    useCommandActionStore.setState({ okReady: true });
    const before = useCommandActionStore.getState().submitNonce;
    const ok = find(open(), "OK");
    expect(ok).toMatchObject({ shortcut: "Enter" });
    ok?.onSelect();
    expect(useCommandActionStore.getState().submitNonce).toBe(before + 1);
  });

  it("counts the picks and clears them", () => {
    useEdgePickStore.setState({ picked: [{}, {}, {}] as never });
    expect(open().heading?.label).toBe("Fillet, 3 edges");
    find(open(), "Clear picks")?.onSelect();
    expect(open().heading?.label).toBe("Fillet");
    expect(labels(open())).not.toContain("Clear picks");
  });

  it("prints Esc only when Escape would cancel", () => {
    expect(find(open(), "Cancel")?.shortcut).toBe("Esc");
    expect(find(open(false), "Cancel")?.shortcut).toBeUndefined();
  });
});

it("Measure drops its picks, or stops", () => {
  useMeasureStore.getState().activate();
  expect(labels(measureMenu(VIEWS))).toEqual(["Stop measuring", "Fit"]);
  useMeasureStore.getState().pickEdge(0);
  const menu = measureMenu(VIEWS);
  expect(menu.heading?.label).toBe("Measure, 1 pick");
  find(menu, "Clear picks")?.onSelect();
  expect(useMeasureStore.getState().picks).toEqual([]);
  find(menu, "Stop measuring")?.onSelect();
  expect(useMeasureStore.getState().active).toBe(false);
});

it("the plane step can be cancelled", () => {
  expect(labels(planePickMenu(vi.fn(), true))).toEqual(["Cancel"]);
});

describe("in a sketch", () => {
  beforeEach(() => {
    store().exit();
    store().begin();
    store().choosePlane("XY");
  });

  it("is about the command only while one is part-way", () => {
    expect(sketching()).toBeNull();
    store().setTool("line");
    expect(sketching()).toBeNull();
    click(10, 10);
    expect(sketching()?.heading?.label).toBe("Line");
  });

  it("End line keeps what is drawn and puts the tool down", () => {
    store().setTool("line");
    click(10, 10);
    click(30, 14);
    find(sketching(), "End line")?.onSelect();
    expect(store()).toMatchObject({ tool: "select", pending: [] });
    expect(store().entities).toHaveLength(1);
  });

  it("Cancel drops the open segment and keeps the tool, as Escape does", () => {
    store().setTool("line");
    click(10, 10);
    find(sketching(), "Cancel")?.onSelect();
    expect(store()).toMatchObject({ tool: "line", pending: [] });
  });

  it("Undo last point goes on from the point before, in the same chain", () => {
    store().setTool("line");
    click(10, 10);
    expect(labels(sketching())).not.toContain("Undo last point");
    click(30, 14);
    click(44, 37);
    find(sketching(), "Undo last point")?.onSelect();
    expect(store().entities).toHaveLength(1);
    expect(store().pending).toEqual([{ x: 30, y: 14 }]);

    click(17, 41);
    // The new segment is joined to the first, and the loop still closes.
    expect(store().constraints.map((c) => c.kind)).toContain("coincident");
    click(10, 10);
    expect(store().entities).toHaveLength(3);
    expect(store().pending).toEqual([]);
  });

  it("Undo last point keeps the joint after a solve moved the segment", () => {
    store().toggleSnap();
    store().setTool("line");
    click(10, 34);
    click(40, 35.2);
    click(52, 27);
    // The save's answer: the first line is level now, and the joint moved.
    store().adoptSolved(
      store().entities.map((e, i) =>
        e.kind !== "line"
          ? e
          : i === 0
            ? { ...e, end: { x: 40, y: 34.6 } }
            : { ...e, start: { x: 40, y: 34.6 } },
      ),
      null,
    );
    find(sketching(), "Undo last point")?.onSelect();
    const [first] = store().entities;
    if (first?.kind !== "line") throw new Error("the first line is gone");
    expect(store().pending).toEqual([first.end]);

    click(56, 40);
    const next = store().entities.at(-1)?.id;
    expect(store().constraints).toContainEqual({
      kind: "coincident",
      a: { entity: next, point: "start" },
      b: { entity: first.id, point: "end" },
    });
  });

  it("offers no Undo last point on a line just started from an older one", () => {
    store().setTool("line");
    click(10, 10);
    click(30, 14);
    store().setTool("select");
    store().setTool("line");
    click(30, 14);
    expect(sketching()?.heading?.label).toBe("Line");
    expect(labels(sketching())).not.toContain("Undo last point");
  });

  /** A save's answer that moves every line, by a different amount each time. */
  const solve = (by: number) =>
    store().adoptSolved(
      store().entities.map((e) =>
        e.kind !== "line"
          ? e
          : {
              ...e,
              start: { x: e.start.x + by, y: e.start.y - by },
              end: { x: e.end.x + by, y: e.end.y - by },
            },
      ),
      null,
    );

  it("Undo last point stops at the chain's own first point, saves or not", () => {
    store().toggleSnap();
    store().setTool("line");
    click(10, 34);
    click(40, 35.2);
    const older = store().entities[0]?.id;
    store().setTool("select");
    store().setTool("line");
    click(40, 35.2); // a new chain, on the older line's end
    solve(0.3);
    click(52, 27);
    solve(0.4);
    click(70, 40);
    solve(0.5);
    click(81, 22);
    solve(0.6);
    for (const left of [3, 2, 1]) {
      find(sketching(), "Undo last point")?.onSelect();
      expect(store().entities).toHaveLength(left);
      solve(0.2);
    }
    expect(store().entities[0]?.id).toBe(older);
    expect(sketching()?.heading?.label).toBe("Line");
    expect(labels(sketching())).not.toContain("Undo last point");
    // And it still hangs from the older line.
    click(60, 50);
    expect(store().constraints).toContainEqual({
      kind: "coincident",
      a: { entity: store().entities.at(-1)?.id, point: "start" },
      b: { entity: older, point: "end" },
    });
  });

  it.each([
    ["straight after the click, one step with it", 0],
    ["later, a step of its own", 1],
  ])("Undo last point takes a typed length back: typed %s", (_when, steps) => {
    store().toggleSnap();
    store().setTool("line");
    click(10, 34);
    click(40, 44);
    click(60, 20);
    const before = store().past.length;
    if (steps > 0) {
      useSketchStore.setState({ revision: store().revision + 1 });
    }
    store().commitDrawDimensions({ length: 50 }, {});
    expect(store().constraints.map((c) => c.kind)).toContain("distance");
    expect(store().past).toHaveLength(before + steps);
    find(sketching(), "Undo last point")?.onSelect();
    expect(store().entities).toHaveLength(1);
    expect(store().constraints.map((c) => c.kind)).not.toContain("distance");
    expect(store().pending).toEqual([{ x: 40, y: 44 }]);
  });

  it("Undo back to the first point starts again from it", () => {
    store().setTool("line");
    click(10, 10);
    click(30, 14);
    find(sketching(), "Undo last point")?.onSelect();
    expect(store().entities).toHaveLength(0);
    expect(store().pending).toEqual([{ x: 10, y: 10 }]);
  });

  it("Mirror's picks can be cleared, with no false Esc", () => {
    store().setTool("line");
    click(10, 10);
    click(30, 14);
    store().setTool("mirror");
    expect(sketching()).toBeNull();
    store().toggleMirrorTarget("e1");
    const menu = sketching();
    expect(menu?.heading?.label).toBe("Mirror, 1 pick");
    expect(find(menu, "Cancel")?.shortcut).toBeUndefined();
    find(menu, "Clear picks")?.onSelect();
    expect(store()).toMatchObject({ tool: "mirror", mirror: { targets: [] } });
  });

  it("a waiting Dimension can be cancelled", () => {
    const none: SketchPick[] = [];
    useSketchStore.setState({ selection: none });
    store().applyConstraint("distance");
    expect(sketching()?.heading?.label).toBe("Dimension");
    find(sketching(), "Cancel")?.onSelect();
    expect(store().dimensionPick).toBeNull();
  });
});
