import type { ContextMenuItem } from "@loft/design";
import { describe, expect, it, vi } from "vitest";

import type { InstanceResponse } from "../api/assemblies";
import type { CommandEntry } from "../shortcuts/commandSearch";
import {
  type AssemblyMenu,
  componentMenu,
  copiesMenu,
  type CopiesMenuInput,
  type ComponentMenuState,
  emptyAssemblyMenu,
  jointMenu,
  openCommandMenu,
} from "./assemblyMenus";
import type { PartFileActions } from "./usePartMoves";

const plate = {
  id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  name: "Hole plate <1>",
  ref_document_kind: "part",
  grounded: false,
} as InstanceResponse;

const keysOf = (menu: AssemblyMenu): string[] =>
  menu.sections.flatMap((section) => section.items.map((item) => item.key));

/** Every row of the menu, and of More, by key. */
const rowsOf = (menu: AssemblyMenu): Map<string, ContextMenuItem> =>
  new Map(
    menu.sections
      .flatMap((section) => section.items)
      .flatMap((item) => [item, ...(item.submenu ?? [])])
      .map((item) => [item.key, item]),
  );

function component(
  instance: InstanceResponse = plate,
  over: Partial<ComponentMenuState> = {},
  fastener = false,
  partFile: PartFileActions | null = null,
) {
  const actions = {
    ...(fastener
      ? { editFastener: vi.fn() }
      : { editInPlace: vi.fn(), open: vi.fn() }),
    rename: vi.fn(),
    move: vi.fn(),
    copy: vi.fn(),
    toggleGrounded: vi.fn(),
    toggleVisibility: vi.fn(),
    isolate: vi.fn(),
    setVisibility: vi.fn(),
    showAll: vi.fn(),
    joint: vi.fn(),
    pattern: vi.fn(),
    mirror: vi.fn(),
    remove: vi.fn(),
    partFile,
  };
  const menu = componentMenu(
    instance,
    {
      visibility: "solid",
      alone: false,
      anyHidden: false,
      busy: false,
      last: null,
      ...over,
    },
    actions,
  );
  return { menu, rows: rowsOf(menu), actions };
}

describe("componentMenu", () => {
  it("names the component and lists its rows, Remove last", () => {
    const { menu, actions, rows } = component();
    expect(menu.heading?.label).toBe("Hole plate <1>");
    expect(menu.heading?.detail).toBe("Linked");
    expect(component(plate, { own: true }).menu.heading?.detail).toBe(
      "In this file",
    );
    expect(keysOf(menu)).toEqual([
      "edit-in-place",
      "open",
      "move",
      "copy",
      "ground",
      "hide",
      "isolate",
      "more",
      "remove",
    ]);
    expect(rows.get("more")?.submenu?.map((item) => item.key)).toEqual([
      "rename",
      "joint",
      "pattern",
      "mirror",
      "ghost",
    ]);
    rows.get("remove")?.onSelect();
    expect(actions.remove).toHaveBeenCalledOnce();
  });

  it("offers to let a held component go, in place of moving and grounding", () => {
    const release = vi.fn();
    const held = { ...plate, hold: { gap_mm: 0 } } as unknown as typeof plate;
    const row = componentMenu(
      held,
      {
        visibility: "solid",
        alone: false,
        anyHidden: false,
        busy: false,
        last: null,
      },
      { release, move: () => {}, toggleGrounded: () => {} } as never,
    );
    const items = row.sections.flatMap((section) => section.items);
    expect(row.heading?.detail).toBe("Linked, held on a face");
    expect(items.some((item) => item.key === "ground")).toBe(false);
    expect(items.find((item) => item.key === "move")?.disabledReason).toMatch(
      /Release it/,
    );
    items.find((item) => item.key === "release")?.onSelect();
    expect(release).toHaveBeenCalledOnce();
  });

  it("stays within ten rows whatever is repeated", () => {
    for (const last of ["move", "copy", "mate-joint", "pattern", "mirror"]) {
      const { menu } = component(plate, { last, anyHidden: true });
      expect(keysOf(menu)[0]).toBe("repeat");
      expect(keysOf(menu).length).toBeLessThanOrEqual(10);
    }
  });

  it("saves an own part as a file, and copies a linked one with a count", () => {
    const saveOut = vi.fn();
    const own = component(plate, { own: true }, false, { count: 2, saveOut });
    expect(keysOf(own.menu).slice(-3)).toEqual(["save-out", "more", "remove"]);
    own.rows.get("save-out")?.onSelect();
    expect(saveOut).toHaveBeenCalledOnce();

    const copyHere = vi.fn();
    const label = (count: number) =>
      component(plate, {}, false, { count, copyHere }).rows.get("copy-here")
        ?.label;
    expect(label(1)).toBe("Make a copy here");
    expect(label(4)).toBe("Make a copy here (4 components)");
    expect(
      component(plate, { busy: true }, false, { count: 1, copyHere }).rows.get(
        "copy-here",
      )?.disabled,
    ).toBe(true);
    // Still ten rows with one brought up from More: it goes down there.
    for (const last of ["move", "mate-joint"]) {
      const { menu, rows } = component(plate, { last }, false, {
        count: 1,
        copyHere,
      });
      expect(keysOf(menu).length).toBeLessThanOrEqual(10);
      expect(rows.has("copy-here")).toBe(true);
    }
  });

  it("repeats a command on this component, in place of its own row", () => {
    const { rows, actions } = component(plate, { last: "copy" });
    expect(rows.get("repeat")?.label).toBe("Repeat Copy");
    expect(rows.has("copy")).toBe(false);
    rows.get("repeat")?.onSelect();
    expect(actions.copy).toHaveBeenCalledOnce();
    // Not one this menu does not have, or one that cannot start.
    expect(component(plate, { last: "add-part" }).rows.has("repeat")).toBe(
      false,
    );
    expect(
      component({ ...plate, grounded: true }, { last: "move" }).rows.has(
        "repeat",
      ),
    ).toBe(false);
  });

  it("refuses Move on a grounded part but offers Copy", () => {
    const { menu, rows } = component({ ...plate, grounded: true });
    expect(menu.heading?.detail).toBe("Linked, grounded");
    expect(rows.get("move")?.disabled).toBe(true);
    expect(rows.get("move")?.disabledReason).toMatch(/Grounded/);
    expect(rows.get("copy")?.disabled).toBeUndefined();
    expect(rows.get("copy")?.shortcut).toMatch(/^(Ctrl\+D|⌘D)$/);
    expect(rows.get("ground")?.label).toBe("Unground");
  });

  it("holds Copy, Ground and Remove while a write is in flight", () => {
    const { rows } = component(plate, { busy: true });
    expect(rows.get("move")?.disabled).toBeUndefined();
    for (const key of ["copy", "ground", "remove"]) {
      expect(rows.get(key)?.disabledReason).toMatch(/Waiting/);
    }
  });

  it("edits a library fastener's size, not its part", () => {
    const { rows } = component(plate, {}, true);
    expect(rows.has("edit-fastener")).toBe(true);
    expect(rows.has("edit-in-place")).toBe(false);
    expect(rows.has("open")).toBe(false);
  });

  it("prints ⇧V only while that key isolates", () => {
    expect(component().rows.get("isolate")?.shortcut).toBe("⇧V");
    const { rows } = component(plate, {
      visibility: "hidden",
      anyHidden: true,
    });
    expect(rows.get("isolate")?.shortcut).toBeUndefined();
    expect(rows.get("hide")?.label).toBe("Show");
    expect(rows.has("show-all")).toBe(true);
  });
});

describe("jointMenu", () => {
  const input = {
    label: "Revolute 1",
    tag: "J2",
    edit: vi.fn(),
    drive: { run: vi.fn(), blocker: null },
    remove: vi.fn(),
    busy: false,
  };

  it("names the joint and offers Edit, Drive and Remove", () => {
    const menu = jointMenu(input);
    expect(menu.heading).toMatchObject({ label: "Revolute 1", detail: "J2" });
    expect(keysOf(menu)).toEqual(["edit", "drive", "remove"]);
  });

  it("says why it cannot be driven", () => {
    const menu = jointMenu({
      ...input,
      drive: { run: vi.fn(), blocker: "Unground Lid <1> to drive it" },
    });
    expect(rowsOf(menu).get("drive")).toMatchObject({
      disabled: true,
      disabledReason: "Unground Lid <1> to drive it",
    });
  });

  it("offers a relation mate only Remove", () => {
    expect(keysOf(jointMenu({ ...input, edit: null, drive: null }))).toEqual([
      "remove",
    ]);
  });
});

const command = (
  id: string,
  label: string,
  unavailable: string | null = null,
): CommandEntry =>
  ({ id, label, group: "", words: [], run: vi.fn(), unavailable }) as never;

const COMMANDS = [
  command("new-component", "New component"),
  command("add-part", "Link a part"),
  command("fastener", "Insert fastener"),
  command("copy", "Copy"),
  command("interference", "Check interference", "add two parts first"),
  command("view-fit", "Fit to the model"),
  command("view-top", "Top view"),
];

describe("emptyAssemblyMenu", () => {
  const menuFor = (last: string | null, showAll: (() => void) | null = null) =>
    emptyAssemblyMenu({
      commands: COMMANDS,
      last,
      projection: "perspective",
      showAll,
      renderView: vi.fn(),
      partsList: vi.fn(),
    });

  it("adds, frames and checks, with the views under More", () => {
    const menu = menuFor(null);
    expect(menu.heading).toBeUndefined();
    expect(keysOf(menu)).toEqual([
      "new-component",
      "add-part",
      "fastener",
      "view-fit",
      "render",
      "interference",
      "parts-list",
      "more",
    ]);
    expect(rowsOf(menu).get("interference")?.disabledReason).toBe(
      "Add two parts first",
    );
    expect(keysOf(menuFor(null, vi.fn()))).toContain("show-all");
  });

  it("repeats a command, but none that needs a component it does not name", () => {
    const menu = menuFor("add-part");
    expect(menu.sections[0]?.items[0]?.label).toBe("Repeat Link a part");
    expect(keysOf(menu)).not.toContain("add-part");
    expect(keysOf(menuFor("copy"))).not.toContain("repeat");
  });
});

describe("openCommandMenu", () => {
  const input = {
    label: "Distance",
    ok: { run: vi.fn(), blocker: null },
    cancel: vi.fn(),
    escCancels: true,
    clearPicks: vi.fn(),
    commands: COMMANDS,
  };

  it("finishes or cancels the command, and nothing else", () => {
    const menu = openCommandMenu(input);
    expect(menu.heading?.label).toBe("Distance");
    expect(keysOf(menu)).toEqual(["ok", "cancel", "clear-picks", "view-fit"]);
  });

  it("does not print Esc while a pick takes it first", () => {
    const rows = rowsOf(openCommandMenu({ ...input, escCancels: false }));
    expect(rows.get("cancel")?.shortcut).toBeUndefined();
  });

  it("leaves OK out of a command that has none", () => {
    const menu = openCommandMenu({ ...input, ok: null, clearPicks: null });
    expect(keysOf(menu)).toEqual(["cancel", "view-fit"]);
  });
});

describe("copiesMenu", () => {
  const copies = (more: Partial<CopiesMenuInput> = {}) => {
    const input: CopiesMenuInput = {
      name: "Foot",
      count: 4,
      visibility: "solid",
      alone: false,
      grounded: "none",
      busy: false,
      select: vi.fn(),
      ground: vi.fn(),
      remove: vi.fn(),
      open: null,
      toggleVisibility: vi.fn(),
      isolate: vi.fn(),
      setVisibility: vi.fn(),
      ...more,
    };
    const items = copiesMenu(input).sections.flatMap((s) => s.items);
    return { input, items, labels: items.map((item) => item.label) };
  };

  it("acts on all of them, and says how many Delete takes", () => {
    const { input, items, labels } = copies();
    expect(labels).toEqual([
      "Select all",
      "Ground all",
      "Hide all",
      "Isolate all",
      "Ghost",
      "Delete all 4",
    ]);
    items[1]?.onSelect?.();
    expect(input.ground).toHaveBeenCalledWith(true);
  });

  it("moves their part across the line, when they are of one", () => {
    const partFile = { count: 5, copyHere: vi.fn() };
    // One of the five stands apart, under another name: it is taken too.
    expect(copies({ partFile }).labels).toContain(
      "Make a copy here (5 components)",
    );
  });

  it("offers both ways for a mixture, and waits for a write", () => {
    expect(copies({ grounded: "all" }).labels).not.toContain("Ground all");
    const { items } = copies({ grounded: "some", busy: true });
    expect(
      items.filter((item) => item.disabled).map((item) => item.label),
    ).toEqual(["Ground all", "Unground all", "Delete all 4"]);
  });
});
