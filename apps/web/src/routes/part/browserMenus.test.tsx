import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ContextMenuItem } from "@loft/design";
import type { FeatureResponse } from "../../api/parts";
import { computeBodies } from "../../features/bodies";
import { usePartBrowserStore } from "../../features/partBrowserStore";
import {
  commandEntries,
  PART_COMMANDS,
  viewActions,
} from "../../shortcuts/commands";
import { usePartViewStore } from "../../viewport/partView";
import {
  bodyMenu,
  featureMenu,
  groupMenu,
  originMenu,
  type FeatureMenuContext,
} from "./browserMenus";
import {
  emptySpaceMenu,
  faceMenu,
  type PartMenu,
  type ViewportMenuInput,
} from "./viewportMenu";

function made(id: string, name: string, type: string, params: object = {}) {
  return {
    id,
    name,
    part_id: "p",
    order_index: 0,
    created_at: "",
    updated_at: "",
    rolled_back: false,
    feature: { type, version: 1, params },
  } as unknown as FeatureResponse;
}

const profile = (feature_id: string) => ({
  profile: { kind: "feature", feature_id },
  distance_mm: 5,
  operation: "add",
  direction: "normal",
});
const SKETCH = made("s1", "Base sketch", "sketch");
const BASE = made("e1", "Base", "extrude", profile("s1"));
const ROUNDS = made("f1", "Rounds", "fillet", {
  edges: { kind: "all_edges" },
  radius_mm: 1,
});
const FEATURES = [SKETCH, BASE, ROUNDS];

function context(extra: Partial<FeatureMenuContext> = {}): FeatureMenuContext {
  return {
    features: FEATURES,
    rollbackId: null,
    rollbackBlocked: undefined,
    hasBody: true,
    sketching: false,
    deletingId: null,
    suppressingId: null,
    closedProfileIds: new Set(["s1"]),
    moves: { up: undefined, down: vi.fn() },
    edit: vi.fn(),
    rename: vi.fn(),
    toggleSuppress: vi.fn(),
    requestDelete: vi.fn(),
    openScopedVerb: vi.fn(),
    updatePlugins: vi.fn(),
    moveRollback: vi.fn(),
    extrude: vi.fn(),
    sketchOn: undefined,
    ...extra,
  };
}

/** Every row in reading order: More, then what it opens. */
const rowsOf = (menu: PartMenu): ContextMenuItem[] =>
  menu.sections
    .flatMap((section) => section.items)
    .flatMap((item) => [item, ...(item.submenu ?? [])]);
const menuOf = (feature: FeatureResponse, at: FeatureMenuContext) =>
  rowsOf(featureMenu(feature, at));
const labels = (items: readonly { label: string }[]) =>
  items.map((item) => item.label);

beforeEach(() => {
  usePartViewStore.getState().setSubject("other");
  usePartViewStore.getState().setSubject("p");
  usePartViewStore.getState().setPartitioned(true);
});

describe("a feature's menu", () => {
  it("lists the shared map's rows in its order, Delete last", () => {
    expect(labels(menuOf(BASE, context()))).toEqual([
      "Edit",
      "Edit sketch",
      "Rename",
      "Roll back to here",
      "Suppress",
      "Pattern",
      "Mirror",
      "More",
      "Show what uses it",
      "Move up",
      "Move down",
      "Delete",
    ]);
  });

  it("leaves out what a feature cannot do, and says why a row is gray", () => {
    const items = menuOf(ROUNDS, context());
    expect(labels(items)).not.toContain("Pattern");
    expect(labels(items)).not.toContain("Edit sketch");
    // The last feature is where the timeline already is.
    expect(labels(items)).not.toContain("Roll back to here");
    expect(items.find((item) => item.key === "users")).toMatchObject({
      disabled: true,
      disabledReason: "Nothing uses it",
    });
    expect(items.find((item) => item.key === "move-up")).toMatchObject({
      disabled: true,
    });
  });

  it("does what it says", () => {
    const at = context();
    const run = (feature: FeatureResponse, key: string) =>
      menuOf(feature, at)
        .find((item) => item.key === key)!
        .onSelect();
    run(BASE, "edit-sketch-s1");
    expect(at.edit).toHaveBeenCalledWith(SKETCH);
    run(BASE, "roll-back");
    expect(at.moveRollback).toHaveBeenCalledWith("e1");
    run(SKETCH, "extrude");
    expect(at.extrude).toHaveBeenCalledWith("s1");
    run(SKETCH, "users");
    expect(usePartBrowserStore.getState().usersOf).toBe("s1");
  });

  it("rolls forward and to the end from a rolled-back row", () => {
    const at = context({ rollbackId: "s1" });
    const items = menuOf(BASE, at);
    expect(labels(items)).toContain("Roll forward to here");
    items.find((item) => item.key === "roll-to-end")!.onSelect();
    expect(at.moveRollback).toHaveBeenCalledWith(null);
  });

  it("holds the commands that would drop an open sketch", () => {
    const items = menuOf(SKETCH, context({ sketching: true }));
    expect(items.find((item) => item.key === "extrude")).toMatchObject({
      disabled: true,
      disabledReason: "Finish the open sketch first",
    });
  });

  it("offers no move from the timeline", () => {
    expect(labels(menuOf(BASE, context({ moves: undefined })))).not.toContain(
      "Move up",
    );
  });
});

describe("the other rows' menus", () => {
  it("hides, isolates and ghosts a body, and says when it cannot", () => {
    const [body] = computeBodies(FEATURES);
    usePartViewStore
      .getState()
      .setBodies([{ key: "body:e1", label: "Body 1", lumps: 1 }]);
    const items = () =>
      rowsOf(
        bodyMenu(body!, {
          madeBy: BASE,
          sketching: false,
          rename: vi.fn(),
          edit: vi.fn(),
          openAppearance: vi.fn(),
          openCombine: vi.fn(),
        }),
      );
    expect(labels(items())).toEqual([
      "Hide",
      "Isolate",
      "Rename",
      "Appearance",
      "Show all",
      "More",
      "Ghost",
      "Edit Base",
    ]);
    expect(items()[1]).toMatchObject({
      disabledReason: "This part has only one body",
    });
    items()[0]!.onSelect();
    expect(labels(items())[0]).toBe("Show");
    // Shift+V now brings everything back, so the key moves to that row.
    expect(items()[1]!.shortcut).toBeUndefined();
    expect(items()[4]).toMatchObject({ shortcut: "Shift+V", disabled: false });
  });

  it("starts a sketch on an origin plane, and only shows an axis", () => {
    const sketchOn = vi.fn();
    const at = { sketching: false, sketchOn };
    const plane = rowsOf(originMenu({ kind: "plane", name: "XZ" }, at));
    expect(labels(plane)).toEqual(["New sketch here", "Show"]);
    plane[0]!.onSelect();
    expect(sketchOn).toHaveBeenCalledWith({ kind: "plane", name: "XZ" });
    const axis = originMenu({ kind: "axis", name: "X" }, at);
    expect(labels(rowsOf(axis))).toEqual(["Show"]);
    expect(axis.heading?.label).toBe("X axis");
  });

  it("puts Material before Appearance once there is something to open", () => {
    const openMaterial = vi.fn();
    const [body] = computeBodies(FEATURES);
    const items = rowsOf(
      bodyMenu(body!, {
        madeBy: BASE,
        sketching: false,
        rename: vi.fn(),
        edit: vi.fn(),
        openMaterial,
        openAppearance: vi.fn(),
        openCombine: vi.fn(),
      }),
    );
    expect(labels(items).slice(2, 5)).toEqual([
      "Rename",
      "Material",
      "Appearance",
    ]);
    items[3]!.onSelect();
    expect(openMaterial).toHaveBeenCalledWith(body);
  });
});

const PICKER = { openMaterial: vi.fn(), openAppearance: vi.fn() };

describe("one menu system", () => {
  it("names, draws and keys an action as the 3D view's menu does", () => {
    const run = vi.fn();
    const input: ViewportMenuInput = {
      commands: commandEntries(PART_COMMANDS, {
        sketch: { run },
        measure: { run },
        appearance: { run },
        ...viewActions(),
      }),
      last: null,
      projection: "orthographic",
      sectioning: false,
      showAll: run,
      renderView: null,
      picker: PICKER,
    };
    const inView = new Map(
      [
        emptySpaceMenu(input),
        faceMenu(input, { sketchHere: run, colorFace: run }),
      ]
        .flatMap(rowsOf)
        .map((item) => [item.key, item]),
    );
    const bodies = computeBodies(FEATURES);
    usePartViewStore
      .getState()
      .setBodies([{ key: "body:e1", label: "Body 1", lumps: 1 }]);
    usePartViewStore.getState().toggle("body:e1");
    const inTree = [
      featureMenu(BASE, context()),
      featureMenu(ROUNDS, context({ sketchOn: vi.fn() })),
      bodyMenu(bodies[0]!, {
        madeBy: BASE,
        sketching: false,
        rename: run,
        edit: run,
        openMaterial: run,
        openAppearance: run,
        openCombine: run,
      }),
      originMenu(
        { kind: "plane", name: "XY" },
        { sketching: false, sketchOn: run },
      ),
      groupMenu("bodies", [], PICKER),
    ].flatMap(rowsOf);
    const shared = inTree.filter((item) => inView.has(item.key));
    expect(new Set(shared.map((item) => item.key))).toEqual(
      new Set(["more", "sketch-here", "material", "appearance", "show-all"]),
    );
    for (const item of shared) {
      const { label, icon, shortcut } = inView.get(item.key)!;
      expect(item).toMatchObject({ label, icon });
      expect(item.shortcut).toBe(shortcut);
    }
  });

  it("names the row it is about", () => {
    expect(featureMenu(BASE, context()).heading?.label).toBe("Base");
    expect(groupMenu("features", [], PICKER).heading?.label).toBe("Features");
  });
});
