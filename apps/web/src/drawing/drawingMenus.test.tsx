import type { ContextMenuItem } from "@loft/design";
import { describe, expect, it, vi } from "vitest";

import {
  dimensionMenu,
  type DimensionMenuInput,
  drawingCommandMenu,
  noteMenu,
  type DrawingMenu,
  sheetMenu,
  type SheetMenuInput,
  viewMenu,
  type ViewMenuInput,
} from "./drawingMenus";

const keysOf = (menu: DrawingMenu): string[] =>
  menu.sections.flatMap((section) => section.items.map((item) => item.key));

const rowOf = (menu: DrawingMenu, key: string): ContextMenuItem => {
  const found = menu.sections
    .flatMap((section) => section.items)
    .flatMap((item) => [item, ...(item.submenu ?? [])])
    .find((item) => item.key === key);
  if (found === undefined) throw new Error(`no row ${key}`);
  return found;
};

const dimension = (over: Partial<DimensionMenuInput> = {}) =>
  dimensionMenu({
    value: "Ø9 THRU",
    tolerance: "none",
    tolerances: ["none", "symmetric", "basic"],
    busy: false,
    confirm: null,
    edit: vi.fn(),
    setTolerance: vi.fn(),
    move: vi.fn(),
    remove: vi.fn(),
    ...over,
  });

const source = { kind: "part", update: vi.fn(), open: vi.fn() } as const;

const view = (over: Partial<ViewMenuInput> = {}) =>
  viewMenu({
    name: "Front",
    scale: "1:2",
    scales: [
      { value: "1:1", label: "1:1" },
      { value: "1:2", label: "1:2" },
    ],
    setScale: vi.fn(),
    inLine: null,
    resetPlace: null,
    section: vi.fn(),
    source,
    remove: null,
    busy: false,
    last: null,
    ...over,
  });

const paper = (over: Partial<SheetMenuInput> = {}) =>
  sheetMenu({
    addNote: vi.fn(),
    section: vi.fn(),
    source,
    size: "A3",
    sizes: [{ value: "A3", label: "A3" }],
    setSize: vi.fn(),
    turnTo: "portrait",
    turn: vi.fn(),
    projectionTo: "first angle",
    flipProjection: vi.fn(),
    fit: vi.fn(),
    exports: { svg: vi.fn(), pdf: vi.fn(), dxf: vi.fn() },
    exportBlocked: null,
    busy: false,
    last: null,
    ...over,
  });

describe("a dimension", () => {
  it("is named by what it prints, with Delete last", () => {
    const menu = dimension();
    expect(menu.heading?.label).toBe("Ø9 THRU");
    expect(keysOf(menu)).toEqual(["edit", "tolerance", "move", "delete"]);
  });

  it("offers Confirm first when the part changed, and no Move without an edge", () => {
    const menu = dimension({ confirm: vi.fn(), move: null });
    expect(keysOf(menu)).toEqual(["confirm", "edit", "tolerance", "delete"]);
  });

  it("marks the tolerance in use and dots the ones that ask for a value", () => {
    const setTolerance = vi.fn();
    const menu = dimension({ tolerance: "basic", setTolerance });
    expect(rowOf(menu, "tolerance-basic")["aria-label"]).toMatch(/in use$/);
    expect(rowOf(menu, "tolerance-none")["aria-label"]).toBeUndefined();
    expect(rowOf(menu, "tolerance-symmetric").label).toMatch(/…$/);
    rowOf(menu, "tolerance-symmetric").onSelect?.();
    expect(setTolerance).toHaveBeenCalledWith("symmetric");
  });

  it("changes nothing while an edit is on its way", () => {
    const menu = dimension({ busy: true });
    for (const key of ["tolerance", "move", "delete"]) {
      expect(rowOf(menu, key).disabled).toBe(true);
    }
    expect(rowOf(menu, "edit").disabled).not.toBe(true);
  });
});

describe("a note", () => {
  it("is named by its text, with Edit first and Delete last", () => {
    const menu = noteMenu({
      text: "DEBURR",
      edit: vi.fn(),
      move: vi.fn(),
      remove: vi.fn(),
      busy: false,
    });
    expect(menu.heading?.label).toBe("DEBURR");
    expect(keysOf(menu)).toEqual(["edit", "move", "delete"]);
  });
});

describe("a view", () => {
  it("offers only what the view can do", () => {
    expect(keysOf(view())).toEqual([
      "view-scale",
      "section",
      "reproject",
      "open",
    ]);
    expect(
      keysOf(
        view({
          inLine: { on: true, toggle: vi.fn() },
          resetPlace: vi.fn(),
          section: null,
          remove: { run: vi.fn(), dimensions: 0 },
        }),
      ),
    ).toEqual([
      "view-scale",
      "view-in-line",
      "view-reset",
      "reproject",
      "open",
      "delete",
    ]);
  });

  it("says how many dimensions go with a section", () => {
    const label = (dimensions: number) =>
      rowOf(view({ remove: { run: vi.fn(), dimensions } }), "delete").label;
    expect([0, 1, 2].map(label)).toEqual([
      "Delete",
      "Delete with its dimension",
      "Delete with its 2 dimensions",
    ]);
  });
});

describe("the empty sheet", () => {
  it("has no heading, and puts what adds to it first", () => {
    const menu = paper();
    expect(menu.heading).toBeUndefined();
    expect(keysOf(menu)).toEqual([
      "add-note",
      "section",
      "reproject",
      "paper-size",
      "turn-sheet",
      "projection",
      "fit",
      "export",
    ]);
  });

  it("repeats the last command once, in place of its own row", () => {
    const section = vi.fn();
    const menu = paper({ last: "section", section });
    expect(keysOf(menu)[0]).toBe("repeat");
    expect(keysOf(menu)).not.toContain("section");
    rowOf(menu, "repeat").onSelect?.();
    expect(section).toHaveBeenCalledTimes(1);
  });
});

describe("an open command", () => {
  it("prints Esc only when Esc ends it", () => {
    const menu = (escCancels: boolean) =>
      drawingCommandMenu({
        label: "Dimension",
        place: vi.fn(),
        cancel: vi.fn(),
        escCancels,
      });
    expect(keysOf(menu(true))).toEqual(["command-ok", "command-cancel"]);
    expect(rowOf(menu(true), "command-cancel").shortcut).toBe("Esc");
    expect(rowOf(menu(false), "command-cancel").shortcut).toBeUndefined();
  });
});
